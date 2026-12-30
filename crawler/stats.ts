import { writeFileSync } from "node:fs";
import { DDRAGON_URL } from "../src/lib/ddragon-url.ts";
import {
  RANK_FILTERS,
  type RankFilter,
  REGION_FILTERS,
  type RegionFilter,
  type Role,
  TIERS,
  type Tier,
  type TierListData,
  type TierListEntry,
} from "../src/lib/types.ts";
import { comparePatches, type MatchCount, type MatchStore } from "./db.ts";
import { LADDER_SHARE, type RankTier, tiersIn } from "./pools.ts";

export const TIER_LIST_PATH = "data/tier-list.json";

/** At 100 games a win rate can still be off by about 10 points. */
export const DEFAULT_MIN_GAMES = 100;
/** Wait for this many matches before switching to a new patch. */
export const DEFAULT_MIN_MATCHES = 1000;

/** Off-role picks below this pick rate (in percent) are left out. */
const MIN_PICK_RATE = 0.5;

/** Share of all entries at or above each tier, best first. */
const TIER_CUTOFFS: Record<Tier, number> = { S: 0.1, A: 0.3, B: 0.65, C: 0.9, D: 1 };

/**
 * Few games make a win rate unreliable, so each one is scored as if it had this
 * many extra games at 50%.
 */
const EXTRA_EVEN_GAMES = 200;

/** What presence is worth when ranking champions, in points of win rate. */
const POINTS_PER_PICK_RATE_DOUBLING = 1.25;
const POINTS_PER_BAN_RATE_PERCENT = 0.03;

export interface Champion {
  id: string;
  name: string;
}

/** Riot's match data uses numeric ids, while Data Dragon uses names. */
export async function fetchChampions(): Promise<Map<number, Champion>> {
  const versions: string[] = await fetchJson(`${DDRAGON_URL}/api/versions.json`);
  const { data } = await fetchJson<{ data: Record<string, Champion & { key: string }> }>(
    `${DDRAGON_URL}/cdn/${versions[0]}/data/en_US/champion.json`,
  );
  return new Map(
    Object.values(data).map(({ key, id, name }) => [Number(key), { id, name }]),
  );
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Data Dragon responded with ${res.status}`);
  return res.json() as Promise<T>;
}

/** One list for each region and rank that has enough matches. */
export async function buildTierLists(
  store: MatchStore,
  champions: Map<number, Champion>,
  minGames = DEFAULT_MIN_GAMES,
  minMatches = DEFAULT_MIN_MATCHES,
): Promise<TierListData[]> {
  const lists: TierListData[] = [];
  for (const { value: region } of REGION_FILTERS) {
    for (const { value: rank } of RANK_FILTERS) {
      const list = await buildTierList(store, champions, region, rank, minGames, minMatches);
      if (list) lists.push(list);
    }
  }
  return lists;
}

/** Null until some patch has enough matches. */
export async function buildTierList(
  store: MatchStore,
  champions: Map<number, Champion>,
  region: RegionFilter,
  rank: RankFilter,
  minGames: number,
  minMatches: number,
): Promise<TierListData | null> {
  const current = weighPatches(await store.matchCounts(region), tiersIn(rank)).find(
    ({ weighted }) => weighted >= minMatches,
  );
  if (!current) return null;

  const { patch, weights, weighted, matches } = current;
  const percent = (count: number) => (count / weighted) * 100;

  const bans = new Map<number, number>();
  for (const { tier, championId, bans: count } of await store.banTotals(region, patch)) {
    const weight = weights.get(tier) ?? 0;
    bans.set(championId, (bans.get(championId) ?? 0) + count * weight);
  }

  const totals = new Map<string, WeightedPicks>();
  for (const { tier, championId, role, games, wins } of await store.pickTotals(region, patch)) {
    const weight = weights.get(tier);
    if (!weight) continue;
    const key = `${championId}:${role}`;
    const total = totals.get(key) ?? { championId, role, games: 0, weighted: 0, wins: 0 };
    total.games += games;
    total.weighted += games * weight;
    total.wins += wins * weight;
    totals.set(key, total);
  }

  const rows = [...totals.values()].flatMap((total) => {
    const champion = champions.get(total.championId);
    const pickRate = percent(total.weighted);
    if (!champion || total.weighted < minGames || pickRate < MIN_PICK_RATE) return [];

    return [
      {
        championId: champion.id,
        name: champion.name,
        role: total.role,
        games: total.games,
        winRate: round((total.wins / total.weighted) * 100),
        pickRate: round(pickRate),
        banRate: round(percent(bans.get(total.championId) ?? 0)),
      },
    ];
  });

  if (rows.length === 0) return null;

  return {
    patch,
    rank,
    region,
    matches,
    minGames,
    updatedAt: new Date().toISOString(),
    entries: assignTiers(rows),
  };
}

/**
 * Sorts by strength, best first. Ranked across all roles, so a tier means the
 * same in every role filter.
 */
export function assignTiers(rows: Omit<TierListEntry, "tier">[]): TierListEntry[] {
  const championPicks = new Map<string, number>();
  for (const { championId, pickRate } of rows) {
    championPicks.set(championId, (championPicks.get(championId) ?? 0) + pickRate);
  }

  return rows
    .map((row) => {
      // Bans don't have a role, so they're split by how often each one is played.
      const roleShare = row.pickRate / championPicks.get(row.championId)!;
      const adjustedWinRate =
        (row.winRate * row.games + 50 * EXTRA_EVEN_GAMES) / (row.games + EXTRA_EVEN_GAMES);
      const score =
        adjustedWinRate +
        // Logarithmic, so 2% to 4% matters as much as 10% to 20%.
        POINTS_PER_PICK_RATE_DOUBLING * Math.log2(row.pickRate) +
        POINTS_PER_BAN_RATE_PERCENT * row.banRate * roleShare;
      return { row, score };
    })
    .sort((a, b) => b.score - a.score || b.row.winRate - a.row.winRate)
    .map(({ row }, i) => ({ ...row, tier: tierFor(i, rows.length) }));
}

/**
 * Deletes a region's matches from before the patch its "All Ranks" list is on.
 * Other ranks can take longer to switch, but their old lists are already saved.
 */
export async function deleteOldMatches(store: MatchStore, lists: TierListData[]) {
  let deleted = 0;
  for (const { region, rank, patch } of lists) {
    if (rank !== "all") continue;
    const old = (await store.matchCounts(region))
      .map((count) => count.patch)
      .filter((other) => comparePatches(other, patch) < 0);
    if (old.length > 0) deleted += await store.deleteMatches(region, [...new Set(old)]);
  }
  if (deleted > 0) await store.reclaimSpace();
  return deleted;
}

interface WeightedPicks {
  championId: number;
  role: Role;
  games: number;
  /** Games and wins after weighting. */
  weighted: number;
  wins: number;
}

/**
 * Every tier is crawled equally, but most players are in the middle ones. So a
 * tier with more matches than its share of the ladder, compared to the filter's
 * biggest tier, is scaled down. Nothing is scaled up, as that would add noise.
 */
function weighPatches(counts: MatchCount[], tiers: RankTier[]) {
  const biggest = tiers.reduce((a, b) => (LADDER_SHARE[b] > LADDER_SHARE[a] ? b : a));

  return [...Map.groupBy(counts, ({ patch }) => patch)].map(([patch, rows]) => {
    const included = rows.filter(({ tier }) => tiers.includes(tier));
    const base = included.find(({ tier }) => tier === biggest)?.matches ?? 0;
    const weights = new Map<RankTier, number>();
    let weighted = 0;
    let total = 0;

    for (const { tier, matches } of included) {
      const fairShare = (base * LADDER_SHARE[tier]) / LADDER_SHARE[biggest];
      const weight = Math.min(1, fairShare / matches);
      weights.set(tier, weight);
      weighted += matches * weight;
      total += matches;
    }
    return { patch, weights, weighted, matches: total };
  });
}

function tierFor(index: number, total: number): Tier {
  const position = (index + 0.5) / total;
  return TIERS.find((tier) => position <= TIER_CUTOFFS[tier]) ?? "D";
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

export function writeTierLists(lists: TierListData[]) {
  writeFileSync(TIER_LIST_PATH, `${JSON.stringify(lists, null, 2)}\n`);
}
