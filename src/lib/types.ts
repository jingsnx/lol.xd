export const ROLES = ["top", "jungle", "mid", "bottom", "support"] as const;

export type Role = (typeof ROLES)[number];
export type RoleFilter = Role | "all";
/** Best first. */
export const TIERS = ["S", "A", "B", "C", "D"] as const;

export type Tier = (typeof TIERS)[number];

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
  /** Matches with the champion in this role. */
  games: number;
  /** Rates are percentages, 0-100. */
  winRate: number;
  pickRate: number;
  banRate: number;
}

/** One region and rank. The crawler writes a list of these to data/tier-list.json. */
export interface TierListData {
  /** In Data Dragon's numbering, e.g. "16.24". */
  patch: string;
  rank: RankFilter;
  region: RegionFilter;
  matches: number;
  /** Champions with fewer games than this are left out. */
  minGames: number;
  updatedAt: string;
  entries: TierListEntry[];
}
