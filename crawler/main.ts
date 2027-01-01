import { parseArgs } from "node:util";
import { RANK_FILTERS, REGION_FILTERS } from "../src/lib/types.ts";
import { crawl } from "./crawl.ts";
import { connect, MatchStore } from "./db.ts";
import { publishTierLists } from "./publish.ts";
import { RiotClient, RiotKeyError } from "./riot.ts";
import {
  buildTierLists,
  DEFAULT_MIN_GAMES,
  DEFAULT_MIN_MATCHES,
  deleteOldMatches,
  fetchChampions,
  TIER_LIST_PATH,
  writeTierLists,
} from "./stats.ts";

const DEFAULT_MATCHES = 1000;

const USAGE = `Usage:
  npm run crawl -- [--matches ${DEFAULT_MATCHES}] [--hours 4]   Fetch new matches, then update the tier lists
  npm run stats -- [--min-games ${DEFAULT_MIN_GAMES}] [--min-matches ${DEFAULT_MIN_MATCHES}]   Only update the tier lists`;

async function runCrawl(store: MatchStore, target: number, hours?: number) {
  const key = process.env.RIOT_API_KEY;
  if (!key) throw new RiotKeyError("RIOT_API_KEY is not set");

  // The first Ctrl+C, or Kubernetes stopping the pod, stops cleanly and still updates the tier lists.
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());
  if (hours) setTimeout(() => stop.abort(), hours * 60 * 60 * 1000).unref();

  let total = 0;
  try {
    await crawl(new RiotClient(key, stop.signal), store, target, (saved) => {
      total = saved;
      if (saved % 50 === 0) console.log(`${saved}${target === Infinity ? "" : `/${target}`} matches`);
    });
  } catch (error) {
    if (!stop.signal.aborted) throw error;
  } finally {
    console.log(`Saved ${total} new matches`);
  }
}

async function runStats(store: MatchStore, minGames: number, minMatches: number) {
  const lists = await buildTierLists(store, await fetchChampions(), minGames, minMatches);
  for (const { value, label } of REGION_FILTERS) {
    const ready = RANK_FILTERS.filter(({ value: rank }) =>
      lists.some((list) => list.region === value && list.rank === rank),
    );
    console.log(`${label}: ${ready.map((rank) => rank.label).join(", ") || "not enough matches yet"}`);
  }

  if (lists.length > 0) {
    await store.saveTierLists(lists);
    // The copy the site uses in development.
    writeTierLists(await store.tierLists());
    console.log(`Saved ${lists.length} tier lists to the database and ${TIER_LIST_PATH}`);
  } else {
    console.log(
      `Each tier list needs ${minMatches} matches and champions with ${minGames} games`,
    );
  }
  return lists;
}

async function publish(store: MatchStore) {
  const { SITE_URL, SITE_UPDATE_TOKEN } = process.env;
  if (!SITE_URL || !SITE_UPDATE_TOKEN) {
    console.log("Didn't update the site, since SITE_URL or SITE_UPDATE_TOKEN is not set");
    return;
  }
  const lists = await store.tierLists();
  if (lists.length === 0) return;
  try {
    await publishTierLists(SITE_URL, SITE_UPDATE_TOKEN, lists);
    console.log(`Sent ${lists.length} tier lists to ${SITE_URL}`);
  } catch (error) {
    // Not fatal, or Kubernetes would start the whole crawl over. The next run sends them again.
    console.error("Couldn't update the site:", error);
  }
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
      matches: { type: "string" },
      hours: { type: "string" },
      "min-games": { type: "string", default: String(DEFAULT_MIN_GAMES) },
      "min-matches": { type: "string", default: String(DEFAULT_MIN_MATCHES) },
    },
  });
  const [command] = positionals;
  if (command !== "crawl" && command !== "stats") throw new Error(USAGE);

  const hours = values.hours === undefined ? undefined : Number(values.hours);
  // Longer than 24 hours would outlive a development key.
  if (hours !== undefined && !(hours > 0 && hours <= 24)) {
    throw new Error("--hours must be between 0 and 24");
  }
  // With only a time limit, fetch as many matches as fit.
  const target = values.matches
    ? positiveInteger("matches", values.matches)
    : hours
      ? Infinity
      : DEFAULT_MATCHES;
  const minGames = positiveInteger("min-games", values["min-games"]);
  const minMatches = positiveInteger("min-matches", values["min-matches"]);

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");

  const store = await MatchStore.open(connect(url));
  try {
    if (command === "crawl") await runCrawl(store, target, hours);
    const lists = await runStats(store, minGames, minMatches);
    await publish(store);
    if (command === "crawl") {
      const deleted = await deleteOldMatches(store, lists);
      if (deleted > 0) console.log(`Deleted ${deleted} matches from old patches`);
    }
  } finally {
    await store.close();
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
