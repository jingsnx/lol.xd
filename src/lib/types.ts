export const ROLES = ["top", "jungle", "mid", "bottom", "support"] as const;

export type Role = (typeof ROLES)[number];
export type RoleFilter = Role | "all";
export type Tier = "S" | "A" | "B" | "C" | "D";

/** Highest first. Anything ending in "+" includes every rank above it. */
export const RANK_FILTERS = [
  { value: "all", label: "All Ranks" },
  { value: "challenger", label: "Challenger" },
  { value: "grandmaster+", label: "Grandmaster+" },
  { value: "master+", label: "Master+" },
  { value: "diamond+", label: "Diamond+" },
  { value: "emerald+", label: "Emerald+" },
  { value: "platinum+", label: "Platinum+" },
  { value: "gold+", label: "Gold+" },
  { value: "silver+", label: "Silver+" },
  { value: "bronze+", label: "Bronze+" },
  { value: "iron", label: "Iron" },
] as const;

export type RankFilter = (typeof RANK_FILTERS)[number]["value"];

export const REGION_FILTERS = [
  { value: "na", label: "NA" },
  { value: "euw", label: "EUW" },
  { value: "eune", label: "EUNE" },
  { value: "kr", label: "Korea" },
] as const;

export type RegionFilter = (typeof REGION_FILTERS)[number]["value"];

export interface TierListEntry {
  /** Data Dragon id, e.g. "MonkeyKing" for Wukong. */
  championId: string;
  name: string;
  role: Role;
  tier: Tier;
  /** Rates are percentages, 0-100. */
  winRate: number;
  pickRate: number;
  banRate: number;
}
