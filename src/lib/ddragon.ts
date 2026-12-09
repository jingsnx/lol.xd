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

/**
 * Riot names patches by year (26.23), while Data Dragon kept the old
 * season-based major version (16.23.1), which is ten behind.
 */
export function formatPatch(version: string): string {
  const [major, minor] = version.split(".");
  return `${Number(major) + 10}.${minor.padStart(2, "0")}`;
}
