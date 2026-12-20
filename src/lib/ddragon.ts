import { cacheLife } from "next/cache";
import { DDRAGON_URL } from "./ddragon-url";

const FALLBACK_VERSION = "16.23.1";

async function fetchLatestVersion(): Promise<string> {
  "use cache";
  cacheLife("hours");

  const res = await fetch(`${DDRAGON_URL}/api/versions.json`);
  if (!res.ok) throw new Error(`Data Dragon responded with ${res.status}`);
  const versions: string[] = await res.json();
  return versions[0];
}

/** Latest Data Dragon version, or a known-good one if Riot's CDN is down. */
export async function getGameVersion(): Promise<string> {
  try {
    return await fetchLatestVersion();
  } catch {
    return FALLBACK_VERSION;
  }
}
