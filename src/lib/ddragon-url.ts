export const DDRAGON_URL = "https://ddragon.leagueoflegends.com";

export function championIconUrl(version: string, championId: string): string {
  return `${DDRAGON_URL}/cdn/${version}/img/champion/${championId}.png`;
}

/**
 * Riot names patches by year (26.23), while Data Dragon kept the old
 * season-based major version (16.23.1), which is ten behind.
 */
export function formatPatch(version: string): string {
  const [major, minor] = version.split(".");
  return `${Number(major) + 10}.${minor.padStart(2, "0")}`;
}
