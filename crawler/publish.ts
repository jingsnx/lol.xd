import { setTimeout as sleep } from "node:timers/promises";
import type { TierListData } from "../src/lib/types.ts";

const ATTEMPTS = 3;

/** Sends every tier list to the site, which shows them after its next refresh. */
export async function publishTierLists(
  siteUrl: string,
  token: string,
  lists: TierListData[],
  retryDelayMs = 3000,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(new URL("/api/tier-list", siteUrl), {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(lists),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return;
      throw new Error(`The site responded with ${res.status}: ${(await res.text()).slice(0, 200)}`);
    } catch (error) {
      if (attempt === ATTEMPTS) throw error;
      await sleep(retryDelayMs);
    }
  }
}
