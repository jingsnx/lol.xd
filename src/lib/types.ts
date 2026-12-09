export const ROLES = ["top", "jungle", "mid", "bottom", "support"] as const;

export type Role = (typeof ROLES)[number];
export type RoleFilter = Role | "all";
export type Tier = "S" | "A" | "B" | "C" | "D";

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
