import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, mock, test } from "node:test";
import { crawl, toRecord, type CrawlClient } from "./crawl.ts";
import { comparePatches, MatchStore } from "./db.ts";
import { type Pool, tiersIn } from "./pools.ts";
import {
  msUntilSlot,
  parseRateLimits,
  RiotClient,
  RiotKeyError,
  type RiotMatch,
  withHeadroom,
} from "./riot.ts";
import { buildTierLists } from "./stats.ts";

afterEach(() => mock.restoreAll());

const POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

/** Champions 1-5 beat 6-10, and both teams ban champion 11. */
function fakeMatch(id: string, version = "16.24.1.1", remake = false): RiotMatch {
  return {
    metadata: { matchId: id },
    info: {
      gameVersion: version,
      gameStartTimestamp: 0,
      queueId: 420,
      endOfGameResult: "GameComplete",
      participants: Array.from({ length: 10 }, (_, i) => ({
        championId: i + 1,
        teamPosition: POSITIONS[i % 5],
        win: i < 5,
        gameEndedInEarlySurrender: remake,
      })),
      teams: [
        { bans: [{ championId: 11 }, { championId: -1 }] },
        { bans: [{ championId: 11 }] },
      ],
    },
  };
}

/** Puts the players in one pool. The others are empty. */
function fakeClient(
  histories: Record<string, string[]>,
  matches: Record<string, RiotMatch>,
  home: Pool = { region: "na", tier: "GOLD" },
) {
  const fetched: string[] = [];
  const entriesOf = ({ region, tier }: Pool) =>
    region === home.region && tier === home.tier
      ? Object.keys(histories).map((puuid) => ({ puuid, inactive: false }))
      : [];
  const client: CrawlClient = {
    leagueEntries: async (pool, division, page) =>
      division === "I" && page === 1 ? entriesOf(pool) : [],
    apexEntries: async (pool) => entriesOf(pool),
    matchIds: async (_region, puuid) => histories[puuid],
    match: async (_region, id) => {
      fetched.push(id);
      return matches[id] ?? null;
    },
  };
  return { client, fetched };
}

const champions = new Map(
  Array.from({ length: 11 }, (_, i) => [i + 1, { id: `C${i + 1}`, name: `C${i + 1}` }]),
);

test("waits until the oldest blocking call leaves the window", () => {
  const limits = parseRateLimits("2:1,3:120");
  assert.equal(msUntilSlot([], limits, 1000), 0);
  assert.equal(msUntilSlot([900, 950], limits, 1000), 1000);
  assert.equal(msUntilSlot([0, 5000, 9000], limits, 20_000), 100_100);
});

test("stays below the reported limits", () => {
  assert.deepEqual(withHeadroom(parseRateLimits("20:1,100:120")), [
    { limit: 18, seconds: 1 },
    { limit: 90, seconds: 120 },
  ]);
});

test("sorts patches numerically", () => {
  assert.ok(comparePatches("16.10", "16.9") > 0);
  assert.ok(comparePatches("16.1", "15.24") > 0);
});

test("waits out a 429 and gives up on a rejected key", async () => {
  const replies = [
    new Response("", { status: 429, headers: { "retry-after": "1" } }),
    Response.json(["NA1_1"]),
    new Response("", { status: 401 }),
  ];
  const fetchMock = mock.method(globalThis, "fetch", async () => replies.shift()!);
  const client = new RiotClient("key");

  const start = performance.now();
  assert.deepEqual(await client.matchIds("na", "player", new Date(0), 1), ["NA1_1"]);
  assert.ok(performance.now() - start >= 990);

  await assert.rejects(client.match("na", "NA1_1"), RiotKeyError);
  assert.equal(fetchMock.mock.callCount(), 3);
});

test("marks remakes void and drops skipped bans", () => {
  assert.equal(toRecord(fakeMatch("a", "16.24.1.1", true), "GOLD").void, true);
  const record = toRecord(fakeMatch("a"), "GOLD");
  assert.equal(record.void, false);
  assert.equal(record.patch, "16.24");
  assert.deepEqual(record.bans, [11, 11]);
});

test("fetches shared matches once and stops at older patches", async () => {
  const store = new MatchStore(":memory:");
  const { client, fetched } = fakeClient(
    {
      p1: ["NA1_new", "NA1_old", "NA1_older"],
      p2: ["NA1_new", "NA1_old", "NA1_older"],
    },
    { NA1_new: fakeMatch("NA1_new"), NA1_old: fakeMatch("NA1_old", "16.23.1.1") },
  );
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["NA1_new", "NA1_old"]);
  store.close();
});

test("stops at the target and does not count remakes", async () => {
  const store = new MatchStore(":memory:");
  const { client, fetched } = fakeClient(
    { p1: ["NA1_r", "NA1_a", "NA1_b", "NA1_c"] },
    {
      NA1_r: fakeMatch("NA1_r", "16.24.1.1", true),
      NA1_a: fakeMatch("NA1_a"),
      NA1_b: fakeMatch("NA1_b"),
      NA1_c: fakeMatch("NA1_c"),
    },
  );
  await crawl(client, store, 2);
  assert.deepEqual(fetched, ["NA1_r", "NA1_a", "NA1_b"]);
  assert.equal(store.matchCounts("na")[0].matches, 2);
  store.close();
});

test("expands rank filters", () => {
  assert.deepEqual(tiersIn("challenger"), ["CHALLENGER"]);
  assert.deepEqual(tiersIn("master+"), ["CHALLENGER", "GRANDMASTER", "MASTER"]);
  assert.deepEqual(tiersIn("iron"), ["IRON"]);
  assert.equal(tiersIn("bronze+").length, 9);
  assert.equal(tiersIn("all").length, 10);
});

test("asks the servers of the player's region", async () => {
  const urls: string[] = [];
  mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    return Response.json([]);
  });
  const client = new RiotClient("key");
  await client.leagueEntries({ region: "eune", tier: "GOLD" }, "II", 3);
  await client.apexEntries({ region: "kr", tier: "GRANDMASTER" });
  await client.matchIds("eune", "player", new Date(0), 1);
  await client.match("kr", "KR_1");
  assert.deepEqual(
    urls.map((url) => url.split("?")[0].replace("https://", "")),
    [
      "eun1.api.riotgames.com/lol/league/v4/entries/RANKED_SOLO_5x5/GOLD/II",
      "kr.api.riotgames.com/lol/league/v4/grandmasterleagues/by-queue/RANKED_SOLO_5x5",
      "europe.api.riotgames.com/lol/match/v5/matches/by-puuid/player/ids",
      "asia.api.riotgames.com/lol/match/v5/matches/KR_1",
    ],
  );
});

test("saves the region and rank a match was found through", async () => {
  const store = new MatchStore(":memory:");
  const { client, fetched } = fakeClient(
    { p1: ["KR_1", "NA1_before-transfer"] },
    { KR_1: fakeMatch("KR_1") },
    { region: "kr", tier: "CHALLENGER" },
  );
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["KR_1"]);
  assert.deepEqual(store.matchCounts("na"), []);
  assert.deepEqual(
    store.matchCounts("kr").map((row) => ({ ...row })),
    [{ patch: "16.24", tier: "CHALLENGER", matches: 1 }],
  );
  store.close();
});

test("crawls the rank with the fewest matches first", async () => {
  const store = new MatchStore(":memory:");
  const now = Date.now();
  store.addPlayers({ region: "na", tier: "GOLD" }, ["gold"], now);
  store.addPlayers({ region: "na", tier: "IRON" }, ["iron"], now);
  // The rest of the ladder is empty, so only these two pools have players.
  store.saveMatch(toRecord(fakeMatch("NA1_0"), "GOLD"));
  const { client, fetched } = fakeClient(
    { gold: ["NA1_gold"], iron: ["NA1_iron"] },
    { NA1_gold: fakeMatch("NA1_gold"), NA1_iron: fakeMatch("NA1_iron") },
    { region: "na", tier: "CHALLENGER" },
  );
  client.apexEntries = async () => [];
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["NA1_iron", "NA1_gold"]);
  store.close();
});

test("stops every region when one fails", async () => {
  const store = new MatchStore(":memory:");
  const { client } = fakeClient({}, {});
  client.apexEntries = async ({ region }) => {
    if (region === "kr") throw new RiotKeyError("rejected");
    return [];
  };
  await assert.rejects(crawl(client, store, 100), RiotKeyError);
  store.close();
});

test("computes rates from valid matches on the newest ready patch", () => {
  const store = new MatchStore(":memory:");
  const save = (match: RiotMatch) => store.saveMatch(toRecord(match, "EMERALD"));
  for (let i = 0; i < 4; i++) save(fakeMatch(`NA1_${i}`));
  save(fakeMatch("NA1_remake", "16.24.1.1", true));
  save(fakeMatch("NA1_next-patch", "16.25.1.1"));
  save(fakeMatch("LA1_other-region"));

  // Gold is the biggest rank in "gold+", so it isn't ready without any.
  const lists = buildTierLists(store, champions, 1, 2);
  assert.deepEqual(lists.map(({ region, rank }) => [region, rank]), [["na", "emerald+"]]);

  const [data] = lists;
  assert.equal(data.patch, "16.24");
  assert.equal(data.matches, 4);
  assert.equal(data.entries.length, 10);

  // All roles share one ranking: five winners, then five losers.
  assert.deepEqual(
    data.entries.map((entry) => entry.winRate),
    [100, 100, 100, 100, 100, 0, 0, 0, 0, 0],
  );
  assert.equal(data.entries.map((entry) => entry.tier).join(""), "SAABBBBCCD");

  const winner = data.entries.find((entry) => entry.championId === "C1");
  assert.equal(winner?.role, "top");
  assert.equal(winner.games, 4);
  assert.equal(winner.winRate, 100);
  assert.equal(winner.pickRate, 100);
  assert.equal(winner.banRate, 0);
  assert.deepEqual(buildTierLists(store, champions, 1, 100), []);
  store.close();
});

test("scales down ranks with more matches than their share of the ladder", () => {
  const store = new MatchStore(":memory:");
  // Champion 1 wins every Master match and loses every Grandmaster one.
  for (let i = 0; i < 10; i++) {
    store.saveMatch(toRecord(fakeMatch(`NA1_m${i}`), "MASTER"));
    const match = fakeMatch(`NA1_g${i}`);
    for (const player of match.info.participants) player.win = !player.win;
    store.saveMatch(toRecord(match, "GRANDMASTER"));
  }
  const list = buildTierLists(store, champions, 1, 1).find(({ rank }) => rank === "master+");
  const entry = list?.entries.find(({ championId }) => championId === "C1");
  assert.equal(list?.matches, 20);
  assert.equal(entry?.games, 20);
  // Grandmaster has a tenth of Master's players, so it counts as 1 match: 10 / 11.
  assert.equal(entry.winRate, 90.91);
  assert.equal(entry.pickRate, 100);
  store.close();
});

test("upgrades databases from before ranks were stored", () => {
  const dir = mkdtempSync(join(tmpdir(), "lol-xd-"));
  const path = join(dir, "matches.db");
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE players (puuid TEXT PRIMARY KEY, crawled_at INTEGER);
    CREATE TABLE matches (id TEXT PRIMARY KEY, patch TEXT NOT NULL,
      started_at INTEGER NOT NULL, void INTEGER NOT NULL);
    INSERT INTO players VALUES ('p1', NULL);
    INSERT INTO matches VALUES ('NA1_1', '16.24', 0, 0);
  `);
  old.close();

  // Opened twice, since the upgrade must only run once.
  new MatchStore(path).close();
  const store = new MatchStore(path);
  assert.equal(store.matchCounts("na")[0].tier, "EMERALD");

  const pool: Pool = { region: "na", tier: "DIAMOND" };
  const limits = { rankedAfter: 0, crawledBefore: 1 };
  assert.equal(store.nextPlayer(pool, limits), undefined);
  store.addPlayers(pool, ["p1"], 1);
  assert.equal(store.nextPlayer(pool, limits), "p1");
  store.close();
  rmSync(dir, { recursive: true });
});

test("counts a champion banned by both teams once", () => {
  const store = new MatchStore(":memory:");
  store.saveMatch(toRecord(fakeMatch("NA1_a"), "GOLD"));
  assert.equal(store.banTotals("na", "16.24")[0].bans, 1);
  store.close();
});
