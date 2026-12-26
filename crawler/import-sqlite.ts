/**
 * Copies matches, except remakes, from the old SQLite database to Postgres. Safe to run again.
 * Players are left out, as they have no ranks and are read from the ladder again.
 */
import { DatabaseSync } from "node:sqlite";
import { connect, MatchStore } from "./db.ts";

const BATCH = 5000;

const NOT_REMAKE = "match_id IN (SELECT id FROM matches WHERE void = 0)";

const TABLES = [
  {
    table: "matches",
    columns: "id, patch, started_at, tier",
    select: "id, patch, to_timestamp(started_at / 1000.0), tier",
    types: "id text, patch text, started_at float8, tier text",
    where: "void = 0",
  },
  {
    table: "picks",
    columns: "match_id, champion_id, role, win",
    select: "match_id, champion_id, role, win = 1",
    types: "match_id text, champion_id integer, role text, win integer",
    where: NOT_REMAKE,
  },
  {
    table: "bans",
    columns: "match_id, champion_id",
    select: "match_id, champion_id",
    types: "match_id text, champion_id integer",
    where: NOT_REMAKE,
  },
];

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const source = new DatabaseSync(process.argv[2] ?? "data/matches.db", { readOnly: true });
const target = connect(url);
await MatchStore.open(target);
try {
  for (const { table, columns, select, types, where } of TABLES) {
    const rows = source.prepare(`SELECT ${columns} FROM ${table} WHERE ${where}`).all();
    let added = 0;
    for (let i = 0; i < rows.length; i += BATCH) {
      const result = await target.query(
        `INSERT INTO ${table} (${columns})
         SELECT ${select} FROM json_to_recordset($1::json) AS row (${types})
         ON CONFLICT DO NOTHING`,
        [JSON.stringify(rows.slice(i, i + BATCH))],
      );
      added += result.rowCount ?? 0;
    }
    console.log(`${table}: added ${added} of ${rows.length}`);
  }
} finally {
  await target.end();
  source.close();
}
