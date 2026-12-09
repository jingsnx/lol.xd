export const DDRAGON_URL = "https://ddragon.leagueoflegends.com";

export function championIconUrl(version: string, championId: string): string {
  return `${DDRAGON_URL}/cdn/${version}/img/champion/${championId}.png`;
}
