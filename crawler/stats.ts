import { writeFileSync } from "node:fs";
import { DDRAGON_URL } from "../src/lib/ddragon-url.ts";
import {
  TIERS,
  type Tier,
  type TierListData,
  type TierListEntry,
} from "../src/lib/types.ts";
import type { MatchStore } from "./db.ts";

export const TIER_LIST_PATH = "data/tier-list.json";

/** At 100 games a win rate can still be off by about 10 points. */
export const DEFAULT_MIN_GAMES = 100;
/** Wait for this many matches before switching to a new patch. */
export const DEFAULT_MIN_MATCHES = 1000;

/** Off-role picks below this pick rate (in percent) are left out. */
const MIN_PICK_RATE = 0.5;

/** Share of all entries at or above each tier, best first. */
const TIER_CUTOFFS: Record<Tier, number> = { S: 0.1, A: 0.3, B: 0.65, C: 0.9, D: 1 };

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

/** Null until some patch has enough matches. */
export function buildTierList(
  store: MatchStore,
  champions: Map<number, Champion>,
  minGames = DEFAULT_MIN_GAMES,
  minMatches = DEFAULT_MIN_MATCHES,
): TierListData | null {
  const current = store.patches().find(({ matches }) => matches >= minMatches);
  if (!current) return null;

  const { patch, matches } = current;
  const bans = store.banTotals(patch);
  const percent = (count: number) => (count / matches) * 100;

  const rows = store.pickTotals(patch).flatMap((totals) => {
    const champion = champions.get(totals.championId);
    const pickRate = percent(totals.games);
    if (!champion || totals.games < minGames || pickRate < MIN_PICK_RATE) return [];

    return [
      {
        championId: champion.id,
        name: champion.name,
        role: totals.role,
        winRate: round((totals.wins / totals.games) * 100),
        pickRate: round(pickRate),
        banRate: round(percent(bans.get(totals.championId) ?? 0)),
      },
    ];
  });

  if (rows.length === 0) return null;

  // Ranked across all roles, so a tier means the same in every role filter.
  rows.sort((a, b) => b.winRate - a.winRate || b.pickRate - a.pickRate);
  const entries: TierListEntry[] = rows.map((row, i) => ({
    ...row,
    tier: tierFor(i, rows.length),
  }));

  return { patch, matches, minGames, updatedAt: new Date().toISOString(), entries };
}

function tierFor(index: number, total: number): Tier {
  const position = (index + 0.5) / total;
  return TIERS.find((tier) => position <= TIER_CUTOFFS[tier]) ?? "D";
}

function round(value: number) {
  return Math.round(value * 100) / 100;
}

export function writeTierList(data: TierListData) {
  writeFileSync(TIER_LIST_PATH, `${JSON.stringify(data, null, 2)}\n`);
}
