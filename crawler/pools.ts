import type { RankFilter, RegionFilter } from "../src/lib/types.ts";

/** Highest first, named as in Riot's API. */
export const RANK_TIERS = [
  "CHALLENGER",
  "GRANDMASTER",
  "MASTER",
  "DIAMOND",
  "EMERALD",
  "PLATINUM",
  "GOLD",
  "SILVER",
  "BRONZE",
  "IRON",
] as const;

export type RankTier = (typeof RANK_TIERS)[number];

/** Rough percentage of ranked solo players in each tier, as of late 2026. */
export const LADDER_SHARE: Record<RankTier, number> = {
  CHALLENGER: 0.02,
  GRANDMASTER: 0.05,
  MASTER: 0.5,
  DIAMOND: 4.3,
  EMERALD: 13.4,
  PLATINUM: 18.4,
  GOLD: 23.3,
  SILVER: 20.6,
  BRONZE: 15.7,
  IRON: 3.7,
};

/**
 * `platform` has a region's players and ranks, and starts its match ids.
 * `cluster` has its matches, and can be shared by several regions.
 */
export const REGION_ROUTES: Record<RegionFilter, { platform: string; cluster: string }> = {
  na: { platform: "NA1", cluster: "americas" },
  euw: { platform: "EUW1", cluster: "europe" },
  eune: { platform: "EUN1", cluster: "europe" },
  kr: { platform: "KR", cluster: "asia" },
};

/** Players of one tier in one region. */
export interface Pool {
  region: RegionFilter;
  tier: RankTier;
}

/** The tiers that a rank filter covers, highest first. */
export function tiersIn(rank: RankFilter): RankTier[] {
  if (rank === "all") return [...RANK_TIERS];
  const index = RANK_TIERS.indexOf(rank.replace("+", "").toUpperCase() as RankTier);
  return RANK_TIERS.slice(rank.endsWith("+") ? 0 : index, index + 1);
}
