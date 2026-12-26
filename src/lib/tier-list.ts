import { cacheLife } from "next/cache";
import type { Pool } from "pg";
import { connect } from "../../crawler/db";
import {
  RANK_FILTERS,
  type RankFilter,
  REGION_FILTERS,
  type RegionFilter,
  type TierListData,
} from "./types";

let pool: Pool | undefined;

/**
 * Stats saved by the crawler, or null if there are none for this filter.
 * Throws if the database is down, so that Next.js keeps the last good page.
 */
export async function getTierList(
  region: string | null,
  rank: string | null,
): Promise<TierListData | null> {
  // Checked before the cache, so that made-up filters don't fill it.
  const knownRegion = REGION_FILTERS.find(({ value }) => value === region)?.value;
  const knownRank = RANK_FILTERS.find(({ value }) => value === rank)?.value;
  if (!knownRegion || !knownRank || !process.env.DATABASE_URL) return null;
  return fetchTierList(knownRegion, knownRank);
}

async function fetchTierList(
  region: RegionFilter,
  rank: RankFilter,
): Promise<TierListData | null> {
  "use cache";
  // The crawler runs once a day, but at an hour that can change.
  cacheLife("hours");

  pool ??= connect(process.env.DATABASE_URL!);
  const { rows } = await pool.query<{ data: TierListData }>(
    "SELECT data FROM tier_lists WHERE region = $1 AND rank = $2",
    [region, rank],
  );
  return rows[0]?.data ?? null;
}
