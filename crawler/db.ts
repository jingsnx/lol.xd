import { Pool as PgPool } from "pg";
import type { RegionFilter, Role, TierListData } from "../src/lib/types.ts";
import { type Pool, type RankTier, REGION_ROUTES } from "./pools.ts";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS players (
    puuid text PRIMARY KEY,
    region text NOT NULL,
    tier text NOT NULL,
    -- When the region and tier were last read from the ladder.
    ranked_at timestamptz NOT NULL,
    crawled_at timestamptz
  );
  CREATE INDEX IF NOT EXISTS players_pool ON players (region, tier);
  CREATE TABLE IF NOT EXISTS matches (
    id text PRIMARY KEY,
    patch text NOT NULL,
    started_at timestamptz NOT NULL,
    -- Tier of the player it was found through, since Riot's match data has none.
    tier text NOT NULL,
    -- In seconds. Null for matches imported from SQLite, like the builds below.
    duration integer
  );
  CREATE INDEX IF NOT EXISTS matches_patch ON matches (patch);
  CREATE TABLE IF NOT EXISTS picks (
    match_id text NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
    champion_id integer NOT NULL,
    role text NOT NULL,
    win boolean NOT NULL,
    -- Item, rune and spell ids from Data Dragon. See Build for their order.
    items integer[],
    trinket integer,
    role_item integer,
    runes integer[],
    stat_shards integer[],
    spells integer[],
    kills smallint,
    deaths smallint,
    assists smallint,
    gold integer,
    cs smallint,
    PRIMARY KEY (match_id, champion_id)
  );
  -- One row per match even if both teams ban the same champion.
  CREATE TABLE IF NOT EXISTS bans (
    match_id text NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
    champion_id integer NOT NULL,
    PRIMARY KEY (match_id, champion_id)
  );
  CREATE TABLE IF NOT EXISTS meta (
    key text PRIMARY KEY,
    value integer NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tier_lists (
    region text NOT NULL,
    rank text NOT NULL,
    data jsonb NOT NULL,
    PRIMARY KEY (region, rank)
  );
`;

/** Match ids start with their region, as in "NA1_123". */
const IN_REGION = "starts_with(matches.id, $1)";

function idPrefix(region: RegionFilter) {
  return `${REGION_ROUTES[region].platform}_`;
}

/** What a player had at the end of the match. */
export interface Build {
  /** In inventory order, which isn't the order they were bought in. */
  items: number[];
  trinket: number | null;
  /** From the role's quest. For bot laners, this holds their boots. */
  roleItem: number | null;
  /** The keystone, the rest of the primary tree, then two from the secondary tree. */
  runes: number[];
  /** Offense, flex, defense. */
  statShards: number[];
  /** Lowest id first, since players put them on different keys. */
  spells: number[];
  kills: number;
  deaths: number;
  assists: number;
  gold: number;
  /** Minions and jungle monsters. */
  cs: number;
}

export interface MatchRecord {
  id: string;
  patch: string;
  startedAt: number;
  tier: RankTier;
  /** In seconds. */
  duration: number;
  picks: ({ championId: number; role: Role; win: boolean } & Build)[];
  bans: number[];
}

export interface MatchCount {
  patch: string;
  tier: RankTier;
  matches: number;
}

export interface PickTotals {
  tier: RankTier;
  championId: number;
  role: Role;
  games: number;
  wins: number;
}

export interface BanTotals {
  tier: RankTier;
  championId: number;
  bans: number;
}

/** The parts of a Postgres client that the store needs. */
export interface Database {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
  end(): Promise<void>;
}

export function connect(url: string) {
  const { href } = withStrictTls(url);
  const pool = new PgPool({ connectionString: href, max: 4, connectionTimeoutMillis: 15_000 });
  // The pool replaces lost idle connections, but without this they'd crash the crawler.
  pool.on("error", (error) => console.warn(`Lost a database connection: ${error.message}`));
  return pool;
}

/** Neon's URLs say "require", which pg warns will stop checking certificates in v9. */
function withStrictTls(url: string) {
  const parsed = new URL(url);
  if (parsed.searchParams.get("sslmode") === "require") {
    parsed.searchParams.set("sslmode", "verify-full");
  }
  return parsed;
}

/** Every write is a single statement, so each one is saved fully or not at all. */
export class MatchStore {
  #db: Database;

  private constructor(db: Database) {
    this.#db = db;
  }

  /** Creates any missing tables. */
  static async open(db: Database) {
    try {
      for (const statement of SCHEMA.split(";")) {
        if (statement.trim()) await db.query(statement);
      }
    } catch (error) {
      await db.end();
      throw error;
    }
    return new MatchStore(db);
  }

  close() {
    return this.#db.end();
  }

  /** Adds players to the pool, moving the ones whose rank has changed. */
  async addPlayers({ region, tier }: Pool, puuids: string[], rankedAt: number) {
    // Postgres can't upsert the same row twice in one statement.
    await this.#db.query(
      `INSERT INTO players (puuid, region, tier, ranked_at)
       SELECT DISTINCT puuid, $2, $3, $4::timestamptz FROM unnest($1::text[]) AS puuid
       ON CONFLICT (puuid) DO UPDATE SET
         region = excluded.region, tier = excluded.tier, ranked_at = excluded.ranked_at`,
      [puuids, region, tier, new Date(rankedAt)],
    );
  }

  /** A random player whose rank is recent, and who wasn't crawled recently. */
  async nextPlayer(
    { region, tier }: Pool,
    { rankedAfter, crawledBefore }: { rankedAfter: number; crawledBefore: number },
  ): Promise<string | undefined> {
    const [row] = await this.#rows<{ puuid: string }>(
      `SELECT puuid FROM players
       WHERE region = $1 AND tier = $2 AND ranked_at > $3
         AND (crawled_at IS NULL OR crawled_at < $4)
       ORDER BY random() LIMIT 1`,
      [region, tier, new Date(rankedAfter), new Date(crawledBefore)],
    );
    return row?.puuid;
  }

  async markCrawled(puuid: string, at: number) {
    await this.#db.query("UPDATE players SET crawled_at = $1 WHERE puuid = $2", [
      new Date(at),
      puuid,
    ]);
  }

  /** The next page of the ladder to read, kept across runs. */
  async seedPage({ region, tier }: Pool): Promise<number> {
    const [row] = await this.#rows<{ value: number }>("SELECT value FROM meta WHERE key = $1", [
      `seed_page:${region}:${tier}`,
    ]);
    return row?.value ?? 1;
  }

  async setSeedPage({ region, tier }: Pool, page: number) {
    await this.#db.query(
      `INSERT INTO meta (key, value) VALUES ($1, $2)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [`seed_page:${region}:${tier}`, page],
    );
  }

  async patchOf(matchId: string): Promise<string | undefined> {
    const [row] = await this.#rows<{ patch: string }>("SELECT patch FROM matches WHERE id = $1", [
      matchId,
    ]);
    return row?.patch;
  }

  /** Does nothing if the match is already saved. */
  async saveMatch(match: MatchRecord) {
    await this.#db.query(
      `WITH saved AS (
         INSERT INTO matches (id, patch, started_at, tier, duration)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING
         RETURNING id
       ), saved_picks AS (
         INSERT INTO picks (match_id, champion_id, role, win, items, trinket, role_item,
           runes, stat_shards, spells, kills, deaths, assists, gold, cs)
         SELECT saved.id, pick.*
         FROM saved, jsonb_to_recordset($6::jsonb) AS pick (
           "championId" integer, role text, win boolean, items integer[], trinket integer,
           "roleItem" integer, runes integer[], "statShards" integer[], spells integer[],
           kills smallint, deaths smallint, assists smallint, gold integer, cs smallint
         )
       )
       INSERT INTO bans (match_id, champion_id)
       SELECT DISTINCT saved.id, champion_id FROM saved, unnest($7::integer[]) AS champion_id`,
      [
        match.id,
        match.patch,
        new Date(match.startedAt),
        match.tier,
        match.duration,
        JSON.stringify(match.picks),
        match.bans,
      ],
    );
  }

  /** Newest patch first. */
  async matchCounts(region: RegionFilter): Promise<MatchCount[]> {
    const rows = await this.#rows<MatchCount>(
      `SELECT patch, tier, COUNT(*)::integer AS matches FROM matches
       WHERE ${IN_REGION}
       GROUP BY patch, tier`,
      [idPrefix(region)],
    );
    return rows.sort((a, b) => comparePatches(b.patch, a.patch));
  }

  pickTotals(region: RegionFilter, patch: string) {
    return this.#rows<PickTotals>(
      `SELECT tier, champion_id AS "championId", role, COUNT(*)::integer AS games,
         (COUNT(*) FILTER (WHERE win))::integer AS wins
       FROM picks JOIN matches ON matches.id = match_id
       WHERE ${IN_REGION} AND patch = $2
       GROUP BY tier, champion_id, role`,
      [idPrefix(region), patch],
    );
  }

  banTotals(region: RegionFilter, patch: string) {
    return this.#rows<BanTotals>(
      `SELECT tier, champion_id AS "championId", COUNT(*)::integer AS bans
       FROM bans JOIN matches ON matches.id = match_id
       WHERE ${IN_REGION} AND patch = $2
       GROUP BY tier, champion_id`,
      [idPrefix(region), patch],
    );
  }

  /** Keeps the saved tier lists that aren't in `lists`, such as ones still on the last patch. */
  async saveTierLists(lists: TierListData[]) {
    await this.#db.query(
      `INSERT INTO tier_lists (region, rank, data)
       SELECT list ->> 'region', list ->> 'rank', list
       FROM jsonb_array_elements($1::jsonb) AS list
       ON CONFLICT (region, rank) DO UPDATE SET data = excluded.data`,
      [JSON.stringify(lists)],
    );
  }

  /** Every saved tier list, including ones that the latest run didn't update. */
  async tierLists(): Promise<TierListData[]> {
    const rows = await this.#rows<{ data: TierListData }>(
      "SELECT data FROM tier_lists ORDER BY region, rank",
      [],
    );
    return rows.map(({ data }) => data);
  }

  /** Also deletes the matches' picks and bans. Returns how many matches there were. */
  async deleteMatches(region: RegionFilter, patches: string[]): Promise<number> {
    const [row] = await this.#rows<{ deleted: number }>(
      `WITH deleted AS (
         DELETE FROM matches WHERE ${IN_REGION} AND patch = ANY($2::text[]) RETURNING id
       )
       SELECT COUNT(*)::integer AS deleted FROM deleted`,
      [idPrefix(region), patches],
    );
    return row.deleted;
  }

  /** Lets new rows use the space of deleted ones. */
  async reclaimSpace() {
    await this.#db.query("VACUUM matches, picks, bans");
  }

  async #rows<T>(sql: string, params: unknown[]): Promise<T[]> {
    return (await this.#db.query(sql, params)).rows as T[];
  }
}

/** Compares numerically, so that 16.9 sorts before 16.10. */
export function comparePatches(a: string, b: string): number {
  const [aMajor, aMinor] = a.split(".").map(Number);
  const [bMajor, bMinor] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}
