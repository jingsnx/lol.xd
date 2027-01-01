import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { get, put } from "@vercel/blob";
import { cacheLife } from "next/cache";
import { RANK_FILTERS, REGION_FILTERS, type TierListData } from "./types";

const BLOB_PATH = "tier-list.json";
/** In seconds, so the site picks up new lists twice a day. */
const REFRESH_INTERVAL = 12 * 60 * 60;

/** Stats from the crawler, or null if there are none for this filter. */
export async function getTierList(
  region: string | null,
  rank: string | null,
): Promise<TierListData | null> {
  const lists = (hasBlobStore() && (await fetchTierLists())) || readLocalTierLists();
  return lists.find((list) => list.region === region && list.rank === rank) ?? null;
}

/** The crawler's latest lists, or null if it hasn't sent any. Remote, so server instances share them. */
async function fetchTierLists(): Promise<TierListData[] | null> {
  "use cache: remote";

  // Skips the CDN, which can keep serving the old file after an update.
  const blob = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!blob?.stream) {
    // Checks often, so that the first lists don't take half a day to show up.
    cacheLife("minutes");
    return null;
  }
  cacheLife({ revalidate: REFRESH_INTERVAL });
  return new Response(blob.stream).json();
}

/** The committed copy, for development and until the crawler has sent its first lists. */
function readLocalTierLists(): TierListData[] {
  const file = path.join(process.cwd(), "data/tier-list.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
}

/** Replaces every list. The site shows the new ones after its next refresh. */
export async function saveTierLists(lists: TierListData[]) {
  await put(BLOB_PATH, JSON.stringify(lists), {
    access: "private",
    allowOverwrite: true,
    contentType: "application/json",
  });
}

/** Vercel sets one of these when a Blob store is connected to the project. */
export function hasBlobStore() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

/** A basic check, so that a broken crawler can't replace good lists with something unreadable. */
export function isTierLists(value: unknown): value is TierListData[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (list) =>
        REGION_FILTERS.some((region) => region.value === list?.region) &&
        RANK_FILTERS.some((rank) => rank.value === list.rank) &&
        typeof list.patch === "string" &&
        Array.isArray(list.entries) &&
        list.entries.length > 0,
    )
  );
}
