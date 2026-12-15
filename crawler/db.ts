import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Role } from "../src/lib/types.ts";

export const DB_PATH = "data/matches.db";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS players (
    puuid TEXT PRIMARY KEY,
    crawled_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    patch TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    -- Remakes and aborted games: kept so they are not fetched again.
    void INTEGER NOT NULL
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

export interface MatchRecord {
  id: string;
  patch: string;
  startedAt: number;
  void: boolean;
  picks: { championId: number; role: Role; win: boolean }[];
  bans: number[];
}

export interface PickTotals {
  championId: number;
  role: Role;
  games: number;
  wins: number;
}

export class MatchStore {
  #db: DatabaseSync;

  constructor(path = DB_PATH) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    this.#db.exec(SCHEMA);
  }

  close() {
    this.#db.close();
  }

  /** Returns how many of the players were new. */
  addPlayers(puuids: string[]): number {
    const insert = this.#db.prepare("INSERT OR IGNORE INTO players (puuid) VALUES (?)");
    let added = 0;
    this.#transaction(() => {
      for (const puuid of puuids) added += Number(insert.run(puuid).changes);
    });
    return added;
  }

  /** A random player not crawled since the given time. */
  nextPlayer(crawledBefore: number): string | undefined {
    const row = this.#db
      .prepare(
        `SELECT puuid FROM players
         WHERE crawled_at IS NULL OR crawled_at < ?
         ORDER BY RANDOM() LIMIT 1`,
      )
      .get(crawledBefore);
    return row?.puuid as string | undefined;
  }

  markCrawled(puuid: string, at: number) {
    this.#db.prepare("UPDATE players SET crawled_at = ? WHERE puuid = ?").run(at, puuid);
  }

  /** Counts up each time, to page through the ranked ladder across runs. */
  nextSeedPage(): number {
    const row = this.#db
      .prepare(
        `INSERT INTO meta (key, value) VALUES ('seed_page', 1)
         ON CONFLICT (key) DO UPDATE SET value = value + 1
         RETURNING value`,
      )
      .get();
    return Number(row!.value);
  }

  resetSeedPage() {
    this.#db.exec("DELETE FROM meta WHERE key = 'seed_page'");
  }

  patchOf(matchId: string): string | undefined {
    const row = this.#db.prepare("SELECT patch FROM matches WHERE id = ?").get(matchId);
    return row?.patch as string | undefined;
  }

  saveMatch(match: MatchRecord) {
    this.#transaction(() => {
      this.#db
        .prepare("INSERT INTO matches (id, patch, started_at, void) VALUES (?, ?, ?, ?)")
        .run(match.id, match.patch, match.startedAt, Number(match.void));

      const pick = this.#db.prepare("INSERT INTO picks VALUES (?, ?, ?, ?)");
      for (const { championId, role, win } of match.picks) {
        pick.run(match.id, championId, role, Number(win));
      }

      const ban = this.#db.prepare("INSERT OR IGNORE INTO bans VALUES (?, ?)");
      for (const championId of match.bans) ban.run(match.id, championId);
    });
  }

  /** Valid matches per patch, newest patch first. */
  patches(): { patch: string; matches: number }[] {
    const rows = this.#db
      .prepare(
        "SELECT patch, COUNT(*) AS matches FROM matches WHERE void = 0 GROUP BY patch",
      )
      .all() as { patch: string; matches: number }[];
    return rows.sort((a, b) => comparePatches(b.patch, a.patch));
  }

  pickTotals(patch: string): PickTotals[] {
    return this.#db
      .prepare(
        `SELECT champion_id AS championId, role, COUNT(*) AS games, SUM(win) AS wins
         FROM picks JOIN matches ON matches.id = match_id
         WHERE patch = ? AND void = 0
         GROUP BY champion_id, role`,
      )
      .all(patch) as unknown as PickTotals[];
  }

  banTotals(patch: string): Map<number, number> {
    const rows = this.#db
      .prepare(
        `SELECT champion_id AS championId, COUNT(*) AS bans
         FROM bans JOIN matches ON matches.id = match_id
         WHERE patch = ? AND void = 0
         GROUP BY champion_id`,
      )
      .all(patch) as { championId: number; bans: number }[];
    return new Map(rows.map(({ championId, bans }) => [championId, bans]));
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
