import { REGION_FILTERS, type RegionFilter, type Role } from "../src/lib/types.ts";
import { type Build, comparePatches, type MatchRecord, type MatchStore } from "./db.ts";
import { type Pool, RANK_TIERS, type RankTier, REGION_ROUTES } from "./pools.ts";
import type { RiotClient, RiotMatch } from "./riot.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Few enough that no single player skews their own champions. */
const MATCHES_PER_PLAYER = 10;
/** Roughly one patch. */
const LOOKBACK_MS = 14 * DAY_MS;
/** Ranks older than this are read from the ladder again. */
const MAX_RANK_AGE_MS = 7 * DAY_MS;

const APEX_TIERS: RankTier[] = ["CHALLENGER", "GRANDMASTER", "MASTER"];
const DIVISIONS = ["I", "II", "III", "IV"];

const ROLE_BY_POSITION: Record<string, Role> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "bottom",
  UTILITY: "support",
};

export type CrawlClient = Pick<
  RiotClient,
  "leagueEntries" | "apexEntries" | "matchIds" | "match"
>;

/**
 * Saves about `target` new matches from all regions, calling `onMatch` after
 * each one. Riot limits each cluster separately, so they are crawled in parallel.
 */
export async function crawl(
  client: CrawlClient,
  store: MatchStore,
  target: number,
  onMatch: (saved: number) => void = () => {},
) {
  let saved = 0;
  let failed = false;
  const isDone = () => failed || saved >= target;

  const clusters = Map.groupBy(
    REGION_FILTERS.map(({ value }) => value),
    (region) => REGION_ROUTES[region].cluster,
  );
  const results = await Promise.allSettled(
    [...clusters.values()].map(async (regions) => {
      try {
        await crawlRegions(client, store, regions, isDone, () => onMatch(++saved));
      } catch (error) {
        // Stops the other clusters too.
        failed = true;
        throw error;
      }
    }),
  );

  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
}

async function crawlRegions(
  client: CrawlClient,
  store: MatchStore,
  regions: RegionFilter[],
  isDone: () => boolean,
  onMatch: () => void,
) {
  const pools = new Set<Pool>(
    regions.flatMap((region) => RANK_TIERS.map((tier) => ({ region, tier }))),
  );
  // Patches reach regions at different times.
  const newestPatches = new Map<RegionFilter, string>();
  for (const region of regions) {
    const [newest] = await store.matchCounts(region);
    if (newest) newestPatches.set(region, newest.patch);
  }

  while (!isDone()) {
    const pool = await smallestPool(store, pools, newestPatches);
    if (!pool) return;

    const puuid = await store.nextPlayer(pool, {
      rankedAfter: Date.now() - MAX_RANK_AGE_MS,
      crawledBefore: Date.now() - DAY_MS,
    });
    if (!puuid) {
      if (!(await seedPool(client, store, pool))) {
        // Past the end of the ladder, so start from the top next time.
        await store.setSeedPage(pool, 1);
        pools.delete(pool);
      }
      continue;
    }

    const { region, tier } = pool;
    const since = new Date(Date.now() - LOOKBACK_MS);
    for (const id of await client.matchIds(region, puuid, since, MATCHES_PER_PLAYER)) {
      // From before the player moved here.
      if (!id.startsWith(`${REGION_ROUTES[region].platform}_`)) continue;
      let patch = await store.patchOf(id);

      if (!patch) {
        const match = await client.match(region, id);
        if (!match || isRemake(match)) continue;
        const record = toRecord(match, tier);
        await store.saveMatch(record);
        patch = record.patch;
        onMatch();
      }

      const newest = newestPatches.get(region);
      if (!newest || comparePatches(patch, newest) > 0) newestPatches.set(region, patch);
      // Ids are newest first, so the rest are from old patches too.
      else if (comparePatches(patch, newest) < 0) break;
      if (isDone()) return;
    }
    await store.markCrawled(puuid, Date.now());
  }
}

/** The pool with the fewest matches on its region's newest patch. */
async function smallestPool(
  store: MatchStore,
  pools: Set<Pool>,
  newestPatches: Map<RegionFilter, string>,
): Promise<Pool | undefined> {
  const counts = new Map<string, number>();
  for (const [region, newest] of newestPatches) {
    for (const { patch, tier, matches } of await store.matchCounts(region)) {
      if (patch === newest) counts.set(`${region}:${tier}`, matches);
    }
  }
  const countOf = ({ region, tier }: Pool) => counts.get(`${region}:${tier}`) ?? 0;
  return [...pools].sort((a, b) => countOf(a) - countOf(b))[0];
}

/** Reads the pool's next ladder page. Returns false when there are none left. */
async function seedPool(client: CrawlClient, store: MatchStore, pool: Pool) {
  const page = await store.seedPage(pool);
  const entries = [];

  if (!APEX_TIERS.includes(pool.tier)) {
    for (const division of DIVISIONS) {
      entries.push(...(await client.leagueEntries(pool, division, page)));
    }
  } else if (page === 1) {
    entries.push(...(await client.apexEntries(pool)));
  }

  const active = entries.filter((entry) => !entry.inactive);
  await store.addPlayers(pool, active.map((entry) => entry.puuid), Date.now());
  await store.setSeedPage(pool, page + 1);
  return entries.length > 0;
}

/** Also true for aborted games. Neither is saved. */
export function isRemake({ info }: RiotMatch) {
  return (
    info.participants.some((p) => p.gameEndedInEarlySurrender) ||
    (info.endOfGameResult !== undefined && info.endOfGameResult !== "GameComplete")
  );
}

export function toRecord({ metadata, info }: RiotMatch, tier: RankTier): MatchRecord {
  return {
    id: metadata.matchId,
    // "16.24.846.9498" is patch 16.24, build 846.9498.
    patch: info.gameVersion.split(".").slice(0, 2).join("."),
    startedAt: info.gameStartTimestamp,
    duration: info.gameDuration,
    tier,
    // Riot leaves the position empty when it can't tell.
    picks: info.participants.flatMap((player) => {
      const { championId, teamPosition, win } = player;
      const role = ROLE_BY_POSITION[teamPosition];
      return role ? [{ championId, role, win, ...toBuild(player) }] : [];
    }),
    // -1 means the player skipped their ban.
    bans: info.teams.flatMap((team) =>
      team.bans.map((ban) => ban.championId).filter((id) => id > 0),
    ),
  };
}

function toBuild(player: RiotMatch["info"]["participants"][number]): Build {
  const { perks } = player;
  const runesFrom = (tree: string) =>
    perks.styles
      .find(({ description }) => description === tree)
      ?.selections.map(({ perk }) => perk) ?? [];
  const ascending = (a: number, b: number) => a - b;

  return {
    items: [
      player.item0,
      player.item1,
      player.item2,
      player.item3,
      player.item4,
      player.item5,
    ].filter((id) => id > 0),
    trinket: player.item6 || null,
    roleItem: player.roleBoundItem || null,
    // Riot lists secondary runes in the order they were clicked.
    runes: [...runesFrom("primaryStyle"), ...runesFrom("subStyle").sort(ascending)],
    statShards: [perks.statPerks.offense, perks.statPerks.flex, perks.statPerks.defense],
    spells: [player.summoner1Id, player.summoner2Id].sort(ascending),
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    gold: player.goldEarned,
    cs: player.totalMinionsKilled + player.neutralMinionsKilled,
  };
}
