import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { RegionFilter, Role } from "../src/lib/types.ts";
import { type Pool, type RankTier, REGION_ROUTES } from "./pools.ts";

export const DB_PATH = "data/matches.db";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS players (
    puuid TEXT PRIMARY KEY,
    crawled_at INTEGER,
    region TEXT,
    tier TEXT,
    -- When the region and tier were last read from the ladder.
    ranked_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    patch TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    -- Remakes and aborted games: kept so they are not fetched again.
    void INTEGER NOT NULL,
    -- Tier of the player it was found through, since Riot's match data has none.
    tier TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS matches_patch ON matches (patch);
  CREATE TABLE IF NOT EXISTS picks (
    match_id TEXT NOT NULL REFERENCES matches (id),
    champion_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    win INTEGER NOT NULL,
    PRIMARY KEY (match_id, champion_id)
  ) WITHOUT ROWID;
  -- One row per match even if both teams ban the same champion.
  CREATE TABLE IF NOT EXISTS bans (
    match_id TEXT NOT NULL REFERENCES matches (id),
    champion_id INTEGER NOT NULL,
    PRIMARY KEY (match_id, champion_id)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
`;

/**
 * Databases from before ranks were stored only have matches found through
 * Emerald+ players. Most of those were Emerald, so that is what they count as.
 */
const ADD_RANKS = `
  ALTER TABLE matches ADD COLUMN tier TEXT NOT NULL DEFAULT 'EMERALD';
  ALTER TABLE players ADD COLUMN region TEXT;
  ALTER TABLE players ADD COLUMN tier TEXT;
  ALTER TABLE players ADD COLUMN ranked_at INTEGER;
  DELETE FROM meta WHERE key = 'seed_page';
`;

const COUNTED = "void = 0 AND matches.id GLOB ?";

/** Match ids start with their region, as in "NA1_123". */
function idPattern(region: RegionFilter) {
  return `${REGION_ROUTES[region].platform}_*`;
}

export interface MatchRecord {
  id: string;
  patch: string;
  startedAt: number;
  tier: RankTier;
  void: boolean;
  picks: { championId: number; role: Role; win: boolean }[];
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

export class MatchStore {
  #db: DatabaseSync;

  constructor(path = DB_PATH) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.#db.exec(SCHEMA);
    const hasRanks = this.#db
      .prepare("SELECT 1 FROM pragma_table_info('matches') WHERE name = 'tier'")
      .get();
    if (!hasRanks) this.#transaction(() => this.#db.exec(ADD_RANKS));
    this.#db.exec("CREATE INDEX IF NOT EXISTS players_pool ON players (region, tier)");
  }

  close() {
    this.#db.close();
  }

  /** Adds players to the pool, moving the ones whose rank has changed. */
  addPlayers({ region, tier }: Pool, puuids: string[], rankedAt: number) {
    const upsert = this.#db.prepare(
      `INSERT INTO players (puuid, region, tier, ranked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (puuid) DO UPDATE SET
         region = excluded.region, tier = excluded.tier, ranked_at = excluded.ranked_at`,
    );
    this.#transaction(() => {
      for (const puuid of puuids) upsert.run(puuid, region, tier, rankedAt);
    });
  }

  /** A random player whose rank is recent, and who wasn't crawled recently. */
  nextPlayer(
    { region, tier }: Pool,
    { rankedAfter, crawledBefore }: { rankedAfter: number; crawledBefore: number },
  ): string | undefined {
    const row = this.#db
      .prepare(
        `SELECT puuid FROM players
         WHERE region = ? AND tier = ? AND ranked_at > ?
           AND (crawled_at IS NULL OR crawled_at < ?)
         ORDER BY RANDOM() LIMIT 1`,
      )
      .get(region, tier, rankedAfter, crawledBefore);
    return row?.puuid as string | undefined;
  }

  markCrawled(puuid: string, at: number) {
    this.#db.prepare("UPDATE players SET crawled_at = ? WHERE puuid = ?").run(at, puuid);
  }

  /** The next page of the ladder to read, kept across runs. */
  seedPage({ region, tier }: Pool): number {
    const row = this.#db
      .prepare("SELECT value FROM meta WHERE key = ?")
      .get(`seed_page:${region}:${tier}`);
    return row ? Number(row.value) : 1;
  }

  setSeedPage({ region, tier }: Pool, page: number) {
    this.#db
      .prepare(
        `INSERT INTO meta (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(`seed_page:${region}:${tier}`, page);
  }

  patchOf(matchId: string): string | undefined {
    const row = this.#db.prepare("SELECT patch FROM matches WHERE id = ?").get(matchId);
    return row?.patch as string | undefined;
  }

  saveMatch(match: MatchRecord) {
    this.#transaction(() => {
      this.#db
        .prepare(
          "INSERT INTO matches (id, patch, started_at, void, tier) VALUES (?, ?, ?, ?, ?)",
        )
        .run(match.id, match.patch, match.startedAt, Number(match.void), match.tier);

      const pick = this.#db.prepare("INSERT INTO picks VALUES (?, ?, ?, ?)");
      for (const { championId, role, win } of match.picks) {
        pick.run(match.id, championId, role, Number(win));
      }

      const ban = this.#db.prepare("INSERT OR IGNORE INTO bans VALUES (?, ?)");
      for (const championId of match.bans) ban.run(match.id, championId);
    });
  }

  /** Newest patch first. */
  matchCounts(region: RegionFilter): MatchCount[] {
    const rows = this.#db
      .prepare(
        `SELECT patch, tier, COUNT(*) AS matches FROM matches
         WHERE ${COUNTED}
         GROUP BY patch, tier`,
      )
      .all(idPattern(region)) as unknown as MatchCount[];
    return rows.sort((a, b) => comparePatches(b.patch, a.patch));
  }

  pickTotals(region: RegionFilter, patch: string): PickTotals[] {
    return this.#db
      .prepare(
        `SELECT tier, champion_id AS championId, role, COUNT(*) AS games, SUM(win) AS wins
         FROM picks JOIN matches ON matches.id = match_id
         WHERE patch = ? AND ${COUNTED}
         GROUP BY tier, champion_id, role`,
      )
      .all(patch, idPattern(region)) as unknown as PickTotals[];
  }

  banTotals(region: RegionFilter, patch: string): BanTotals[] {
    return this.#db
      .prepare(
        `SELECT tier, champion_id AS championId, COUNT(*) AS bans
         FROM bans JOIN matches ON matches.id = match_id
         WHERE patch = ? AND ${COUNTED}
         GROUP BY tier, champion_id`,
      )
      .all(patch, idPattern(region)) as unknown as BanTotals[];
  }

  #transaction(work: () => void) {
    this.#db.exec("BEGIN");
    try {
      work();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** Compares numerically, so that 16.9 sorts before 16.10. */
export function comparePatches(a: string, b: string): number {
  const [aMajor, aMinor] = a.split(".").map(Number);
  const [bMajor, bMinor] = b.split(".").map(Number);
  return aMajor - bMajor || aMinor - bMinor;
}
