import { parseArgs } from "node:util";
import { crawl } from "./crawl.ts";
import { MatchStore } from "./db.ts";
import { RiotClient, RiotKeyError } from "./riot.ts";
import {
  buildTierList,
  DEFAULT_MIN_GAMES,
  DEFAULT_MIN_MATCHES,
  fetchChampions,
  TIER_LIST_PATH,
  writeTierList,
} from "./stats.ts";

const USAGE = `Usage:
  npm run crawl -- [--matches 1000]   Fetch new matches, then update the tier list
  npm run stats -- [--min-games ${DEFAULT_MIN_GAMES}] [--min-matches ${DEFAULT_MIN_MATCHES}]   Only update the tier list`;

async function runCrawl(store: MatchStore, target: number) {
  const key = process.env.RIOT_API_KEY;
  if (!key) throw new RiotKeyError("RIOT_API_KEY is not set");

  // The first Ctrl+C stops cleanly and still updates the tier list.
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());

  let total = 0;
  try {
    await crawl(new RiotClient(key, stop.signal), store, target, (saved) => {
      total = saved;
      if (saved % 50 === 0) console.log(`${saved}/${target} matches`);
    });
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    console.log(`Saved ${total} new matches`);
  }
}

async function runStats(store: MatchStore, minGames: number, minMatches: number) {
  const data = buildTierList(store, await fetchChampions(), minGames, minMatches);
  if (data) {
    writeTierList(data);
    console.log(
      `Wrote ${data.entries.length} entries to ${TIER_LIST_PATH} (patch ${data.patch}, ${data.matches} matches)`,
    );
    return;
  }

  const [newest] = store.patches();
  const progress = newest ? `${newest.matches} on patch ${newest.patch}` : "none yet";
  console.log(
    `Not enough matches for a tier list: need ${minMatches} and champions with ${minGames} games, have ${progress}`,
  );
}

function positiveInteger(name: string, value: string) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new Error(`--${name} must be a positive whole number`);
  }
  return number;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      matches: { type: "string", default: "1000" },
      "min-games": { type: "string", default: String(DEFAULT_MIN_GAMES) },
      "min-matches": { type: "string", default: String(DEFAULT_MIN_MATCHES) },
    },
  });
  const [command] = positionals;
  if (command !== "crawl" && command !== "stats") throw new Error(USAGE);

  const target = positiveInteger("matches", values.matches);
  const minGames = positiveInteger("min-games", values["min-games"]);
  const minMatches = positiveInteger("min-matches", values["min-matches"]);

  const store = new MatchStore();
  try {
    if (command === "crawl") await runCrawl(store, target);
    await runStats(store, minGames, minMatches);
  } finally {
    store.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  if (error instanceof RiotKeyError) {
    console.error(
      "Get a new key at https://developer.riotgames.com and save it as RIOT_API_KEY in .env.local. Development keys last 24 hours, and new ones can take a minute to work.",
    );
  }
  process.exitCode = 1;
}
