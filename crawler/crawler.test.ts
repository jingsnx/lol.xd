import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { crawl, toRecord, type CrawlClient } from "./crawl.ts";
import { comparePatches, MatchStore } from "./db.ts";
import {
  msUntilSlot,
  parseRateLimits,
  RiotClient,
  RiotKeyError,
  type RiotMatch,
  withHeadroom,
} from "./riot.ts";
import { buildTierList } from "./stats.ts";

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

function fakeClient(histories: Record<string, string[]>, matches: Record<string, RiotMatch>) {
  const fetched: string[] = [];
  const client: CrawlClient = {
    leagueEntries: async (tier, division, page) =>
      tier === "EMERALD" && division === "I" && page === 1
        ? Object.keys(histories).map((puuid) => ({ puuid, inactive: false }))
        : [],
    masterEntries: async () => [],
    matchIds: async (puuid) => histories[puuid],
    match: async (id) => {
      fetched.push(id);
      return matches[id] ?? null;
    },
  };
  return { client, fetched };
}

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
  assert.deepEqual(await client.matchIds("player", new Date(0), 1), ["NA1_1"]);
  assert.ok(performance.now() - start >= 990);

  await assert.rejects(client.match("NA1_1"), RiotKeyError);
  assert.equal(fetchMock.mock.callCount(), 3);
});

test("marks remakes void and drops skipped bans", () => {
  assert.equal(toRecord(fakeMatch("a", "16.24.1.1", true)).void, true);
  const record = toRecord(fakeMatch("a"));
  assert.equal(record.void, false);
  assert.equal(record.patch, "16.24");
  assert.deepEqual(record.bans, [11, 11]);
});

test("fetches shared matches once and stops at older patches", async () => {
  const store = new MatchStore(":memory:");
  const { client, fetched } = fakeClient(
    { p1: ["new", "old", "older"], p2: ["new", "old", "older"] },
    { new: fakeMatch("new"), old: fakeMatch("old", "16.23.1.1") },
  );
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["new", "old"]);
  store.close();
});

test("stops at the target and does not count remakes", async () => {
  const store = new MatchStore(":memory:");
  const { client, fetched } = fakeClient(
    { p1: ["r", "a", "b", "c"] },
    {
      r: fakeMatch("r", "16.24.1.1", true),
      a: fakeMatch("a"),
      b: fakeMatch("b"),
      c: fakeMatch("c"),
    },
  );
  await crawl(client, store, 2);
  assert.deepEqual(fetched, ["r", "a", "b"]);
  assert.equal(store.patches()[0].matches, 2);
  store.close();
});

test("computes rates from valid matches on the newest ready patch", () => {
  const store = new MatchStore(":memory:");
  for (let i = 0; i < 4; i++) store.saveMatch(toRecord(fakeMatch(`m${i}`)));
  store.saveMatch(toRecord(fakeMatch("remake", "16.24.1.1", true)));
  store.saveMatch(toRecord(fakeMatch("next-patch", "16.25.1.1")));

  const champions = new Map(
    Array.from({ length: 11 }, (_, i) => [i + 1, { id: `C${i + 1}`, name: `C${i + 1}` }]),
  );
  const data = buildTierList(store, champions, 1, 2);
  assert.equal(data?.patch, "16.24");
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
  assert.equal(winner.winRate, 100);
  assert.equal(winner.pickRate, 100);
  assert.equal(winner.banRate, 0);
  assert.equal(buildTierList(store, champions, 1, 100), null);
  store.close();
});

test("counts a champion banned by both teams once", () => {
  const store = new MatchStore(":memory:");
  store.saveMatch(toRecord(fakeMatch("a")));
  assert.equal(store.banTotals("16.24").get(11), 1);
  store.close();
});
