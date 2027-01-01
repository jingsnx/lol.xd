import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { crawl, isRemake, toRecord, type CrawlClient } from "./crawl.ts";
import { comparePatches, MatchStore } from "./db.ts";
import { publishTierLists } from "./publish.ts";
import { type Pool, type RankTier, tiersIn } from "./pools.ts";
import {
  msUntilSlot,
  parseRateLimits,
  RiotClient,
  RiotKeyError,
  type RiotMatch,
  withHeadroom,
} from "./riot.ts";
import { assignTiers, buildTierLists, deleteOldMatches } from "./stats.ts";

afterEach(() => mock.restoreAll());

/** A store in a temporary in-memory Postgres. */
function openStore() {
  const db = new PGlite();
  return MatchStore.open({
    query: (sql, params) => db.query(sql, params),
    end: () => db.close(),
  });
}

const POSITIONS = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];

const runes = (...ids: number[]) => ids.map((perk) => ({ perk }));

/** Champions 1-5 beat 6-10, and both teams ban champion 11. */
function fakeMatch(id: string, version = "16.24.1.1", remake = false): RiotMatch {
  return {
    metadata: { matchId: id },
    info: {
      gameVersion: version,
      gameStartTimestamp: 0,
      gameDuration: 1800,
      queueId: 420,
      endOfGameResult: "GameComplete",
      participants: Array.from({ length: 10 }, (_, i) => ({
        championId: i + 1,
        teamPosition: POSITIONS[i % 5],
        win: i < 5,
        gameEndedInEarlySurrender: remake,
        item0: 3032,
        item1: 0,
        item2: 3085,
        item3: 0,
        item4: 0,
        item5: 0,
        item6: 3340,
        roleBoundItem: i % 5 === 3 ? 3006 : 0,
        perks: {
          statPerks: { offense: 5005, flex: 5008, defense: 5001 },
          styles: [
            { description: "primaryStyle", selections: runes(8008, 9111, 9104, 8017) },
            { description: "subStyle", selections: runes(8345, 8304) },
          ],
        },
        summoner1Id: 21,
        summoner2Id: 4,
        kills: 4,
        deaths: 3,
        assists: 5,
        goldEarned: 9211,
        totalMinionsKilled: 173,
        neutralMinionsKilled: 3,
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

test("recognizes remakes and drops skipped bans", () => {
  assert.equal(isRemake(fakeMatch("a", "16.24.1.1", true)), true);
  assert.equal(isRemake(fakeMatch("a")), false);
  const record = toRecord(fakeMatch("a"), "GOLD");
  assert.equal(record.patch, "16.24");
  assert.deepEqual(record.bans, [11, 11]);
});

test("fetches shared matches once and stops at older patches", async () => {
  const store = await openStore();
  const { client, fetched } = fakeClient(
    {
      p1: ["NA1_new", "NA1_old", "NA1_older"],
      p2: ["NA1_new", "NA1_old", "NA1_older"],
    },
    { NA1_new: fakeMatch("NA1_new"), NA1_old: fakeMatch("NA1_old", "16.23.1.1") },
  );
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["NA1_new", "NA1_old"]);
  await store.close();
});

test("stops at the target and does not save remakes", async () => {
  const store = await openStore();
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
  assert.equal((await store.matchCounts("na"))[0].matches, 2);
  assert.equal(await store.patchOf("NA1_r"), undefined);
  await store.close();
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
  const store = await openStore();
  const { client, fetched } = fakeClient(
    { p1: ["KR_1", "NA1_before-transfer"] },
    { KR_1: fakeMatch("KR_1") },
    { region: "kr", tier: "CHALLENGER" },
  );
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["KR_1"]);
  assert.deepEqual(await store.matchCounts("na"), []);
  assert.deepEqual(
    await store.matchCounts("kr"),
    [{ patch: "16.24", tier: "CHALLENGER", matches: 1 }],
  );
  await store.close();
});

test("crawls the rank with the fewest matches first", async () => {
  const store = await openStore();
  const now = Date.now();
  await store.addPlayers({ region: "na", tier: "GOLD" }, ["gold"], now);
  await store.addPlayers({ region: "na", tier: "IRON" }, ["iron"], now);
  // The rest of the ladder is empty, so only these two pools have players.
  await store.saveMatch(toRecord(fakeMatch("NA1_0"), "GOLD"));
  const { client, fetched } = fakeClient(
    { gold: ["NA1_gold"], iron: ["NA1_iron"] },
    { NA1_gold: fakeMatch("NA1_gold"), NA1_iron: fakeMatch("NA1_iron") },
    { region: "na", tier: "CHALLENGER" },
  );
  client.apexEntries = async () => [];
  await crawl(client, store, 100);
  assert.deepEqual(fetched, ["NA1_iron", "NA1_gold"]);
  await store.close();
});

test("stops every region when one fails", async () => {
  const store = await openStore();
  const { client } = fakeClient({}, {});
  client.apexEntries = async ({ region }) => {
    if (region === "kr") throw new RiotKeyError("rejected");
    return [];
  };
  await assert.rejects(crawl(client, store, 100), RiotKeyError);
  await store.close();
});

test("computes rates from matches on the newest ready patch", async () => {
  const store = await openStore();
  const save = (match: RiotMatch) => store.saveMatch(toRecord(match, "EMERALD"));
  for (let i = 0; i < 4; i++) await save(fakeMatch(`NA1_${i}`));
  await save(fakeMatch("NA1_next-patch", "16.25.1.1"));
  await save(fakeMatch("LA1_other-region"));

  // Gold is the biggest rank in "gold+", so it isn't ready without any.
  const lists = await buildTierLists(store, champions, 1, 2);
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
  assert.deepEqual(await buildTierLists(store, champions, 1, 100), []);
  await store.close();
});

test("ranks by win rate, pick rate and ban rate", () => {
  const entry = (championId: string, winRate: number, pickRate: number, banRate = 0) => ({
    championId,
    name: championId,
    role: "top" as const,
    games: 1000,
    winRate,
    pickRate,
    banRate,
  });
  const order = (...rows: ReturnType<typeof entry>[]) =>
    assignTiers(rows).map(({ championId, winRate }) => `${championId} ${winRate}`);

  assert.deepEqual(order(entry("Niche", 54, 2), entry("Popular", 53, 8)), [
    "Popular 53",
    "Niche 54",
  ]);
  assert.deepEqual(order(entry("Open", 52, 5), entry("Banned", 51, 5, 30)), [
    "Banned 51",
    "Open 52",
  ]);
  // Popularity alone doesn't make up for a much worse win rate.
  assert.deepEqual(order(entry("Weak", 46, 16, 10), entry("Strong", 53, 4)), [
    "Strong 53",
    "Weak 46",
  ]);
  // The off-role only gets a tenth of the bans: 3 of 30.
  assert.deepEqual(
    order(entry("Flex", 48, 2, 30), entry("Flex", 50, 18, 30), entry("Other", 49, 2)),
    ["Flex 50", "Other 49", "Flex 48"],
  );
});

test("scales down ranks with more matches than their share of the ladder", async () => {
  const store = await openStore();
  // Champion 1 wins every Master match and loses every Grandmaster one.
  for (let i = 0; i < 10; i++) {
    await store.saveMatch(toRecord(fakeMatch(`NA1_m${i}`), "MASTER"));
    const match = fakeMatch(`NA1_g${i}`);
    for (const player of match.info.participants) player.win = !player.win;
    await store.saveMatch(toRecord(match, "GRANDMASTER"));
  }
  const lists = await buildTierLists(store, champions, 1, 1);
  const list = lists.find(({ rank }) => rank === "master+");
  const entry = list?.entries.find(({ championId }) => championId === "C1");
  assert.equal(list?.matches, 20);
  assert.equal(entry?.games, 20);
  // Grandmaster has a tenth of Master's players, so it counts as 1 match: 10 / 11.
  assert.equal(entry.winRate, 90.91);
  assert.equal(entry.pickRate, 100);
  await store.close();
});

test("moves players whose rank changed, and skips recently crawled ones", async () => {
  const store = await openStore();
  const gold: Pool = { region: "na", tier: "GOLD" };
  const diamond: Pool = { region: "na", tier: "DIAMOND" };
  const limits = { rankedAfter: 0, crawledBefore: 1000 };
  // Riot can list a player twice if they move while the ladder is being read.
  await store.addPlayers(gold, ["p1", "p1"], 1);
  assert.equal(await store.nextPlayer(gold, limits), "p1");

  await store.addPlayers(diamond, ["p1"], 2);
  assert.equal(await store.nextPlayer(gold, limits), undefined);
  assert.equal(await store.nextPlayer(diamond, limits), "p1");
  assert.equal(await store.nextPlayer(diamond, { ...limits, rankedAfter: 2 }), undefined);

  await store.markCrawled("p1", 1000);
  assert.equal(await store.nextPlayer(diamond, limits), undefined);
  assert.equal(await store.nextPlayer(diamond, { ...limits, crawledBefore: 1001 }), "p1");
  await store.close();
});

test("keeps data when reopened, and ignores matches it already has", async () => {
  const db = new PGlite();
  const open = () =>
    MatchStore.open({ query: (sql, params) => db.query(sql, params), end: async () => {} });
  const pool: Pool = { region: "na", tier: "GOLD" };

  const first = await open();
  assert.equal(await first.seedPage(pool), 1);
  await first.setSeedPage(pool, 2);
  await first.setSeedPage(pool, 3);
  await first.saveMatch(toRecord(fakeMatch("NA1_a"), "GOLD"));

  const second = await open();
  assert.equal(await second.seedPage(pool), 3);
  await second.saveMatch(toRecord(fakeMatch("NA1_a"), "IRON"));
  assert.deepEqual(await second.matchCounts("na"), [
    { patch: "16.24", tier: "GOLD", matches: 1 },
  ]);
  assert.equal((await second.pickTotals("na", "16.24")).length, 10);
  await db.close();
});

test("saves builds and match length", async () => {
  const db = new PGlite();
  const store = await MatchStore.open({
    query: (sql, params) => db.query(sql, params),
    end: () => db.close(),
  });
  await store.saveMatch(toRecord(fakeMatch("NA1_a"), "GOLD"));
  const { rows } = await db.query(
    `SELECT picks.*, duration FROM picks JOIN matches ON matches.id = match_id
     WHERE champion_id IN (3, 4) ORDER BY champion_id`,
  );
  const build = {
    match_id: "NA1_a",
    win: true,
    items: [3032, 3085],
    trinket: 3340,
    runes: [8008, 9111, 9104, 8017, 8304, 8345],
    stat_shards: [5005, 5008, 5001],
    spells: [4, 21],
    kills: 4,
    deaths: 3,
    assists: 5,
    gold: 9211,
    cs: 176,
    duration: 1800,
  };
  assert.deepEqual(rows, [
    { ...build, champion_id: 3, role: "mid", role_item: null },
    { ...build, champion_id: 4, role: "bottom", role_item: 3006 },
  ]);
  await store.close();
});

test("updates saved tier lists and keeps the others", async () => {
  const db = new PGlite();
  const store = await MatchStore.open({
    query: (sql, params) => db.query(sql, params),
    end: () => db.close(),
  });
  await store.saveMatch(toRecord(fakeMatch("NA1_a"), "MASTER"));
  await store.saveMatch(toRecord(fakeMatch("KR_a"), "MASTER"));
  const [na, kr, ...others] = await buildTierLists(store, champions, 1, 1);
  assert.equal(others.length, 0);
  await store.saveTierLists([na, kr]);

  const updated = { ...na, matches: 5 };
  await store.saveTierLists([updated]);
  const { rows } = await db.query("SELECT data FROM tier_lists ORDER BY region DESC");
  assert.deepEqual(rows, [{ data: updated }, { data: kr }]);
  assert.deepEqual(await store.tierLists(), [kr, updated]);
  await store.close();
});

test("deletes old matches once a region's main list is on a newer patch", async () => {
  const db = new PGlite();
  const store = await MatchStore.open({
    query: (sql, params) => db.query(sql, params),
    end: () => db.close(),
  });
  const save = async (id: string, version: string, tier: RankTier = "GOLD") =>
    store.saveMatch(toRecord(fakeMatch(id, version), tier));
  // NA has enough on 16.10, but Korea only has enough on 16.9.
  for (const i of [1, 2]) {
    await save(`NA1_old${i}`, "16.9.1.1");
    await save(`NA1_new${i}`, "16.10.1.1");
    await save(`KR_old${i}`, "16.9.1.1");
  }
  await save("NA1_next", "16.11.1.1");
  await save("KR_older", "16.8.1.1");
  await save("KR_new", "16.10.1.1");
  // Not enough for any list.
  await save("EUW1_old", "16.9.1.1");

  const lists = await buildTierLists(store, champions, 1, 2);
  assert.equal(await deleteOldMatches(store, lists), 3);
  const { rows } = await db.query<{ id: string }>("SELECT id FROM matches ORDER BY id");
  assert.deepEqual(
    rows.map(({ id }) => id),
    ["EUW1_old", "KR_new", "KR_old1", "KR_old2", "NA1_new1", "NA1_new2", "NA1_next"],
  );
  for (const table of ["picks", "bans"]) {
    const left = await db.query(`SELECT DISTINCT match_id FROM ${table}`);
    assert.equal(left.rows.length, 7);
  }
  assert.equal(await deleteOldMatches(store, lists), 0);
  await store.close();
});

test("counts a champion banned by both teams once", async () => {
  const store = await openStore();
  await store.saveMatch(toRecord(fakeMatch("NA1_a"), "GOLD"));
  assert.equal((await store.banTotals("na", "16.24"))[0].bans, 1);
  await store.close();
});

test("sends tier lists to the site, and retries", async () => {
  const statuses = [500, 200];
  const request = mock.method(globalThis, "fetch", async () =>
    new Response("", { status: statuses.shift() }),
  );
  await publishTierLists("https://example.com", "secret", [], 0);
  assert.equal(request.mock.callCount(), 2);
  const [url, init] = request.mock.calls[1].arguments as unknown as [URL, RequestInit];
  assert.equal(url.href, "https://example.com/api/tier-list");
  assert.equal(init.method, "PUT");
  assert.equal(new Headers(init.headers).get("authorization"), "Bearer secret");
});

test("gives up on the site after three tries", async () => {
  const request = mock.method(globalThis, "fetch", async () =>
    new Response("Wrong token", { status: 401 }),
  );
  await assert.rejects(publishTierLists("https://example.com", "secret", [], 0), /401: Wrong token/);
  assert.equal(request.mock.callCount(), 3);
});
