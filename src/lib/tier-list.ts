import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { TierListData } from "./types";

/** Stats written by `npm run crawl`, or null if there are none for this filter. */
export function getTierList(
  region: string | null,
  rank: string | null,
): TierListData | null {
  const file = path.join(process.cwd(), "data/tier-list.json");
  if (!existsSync(file)) return null;
  const lists: TierListData[] = JSON.parse(readFileSync(file, "utf8"));
  return lists.find((list) => list.region === region && list.rank === rank) ?? null;
}
