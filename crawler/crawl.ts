import type { Role } from "../src/lib/types.ts";
import { comparePatches, type MatchRecord, type MatchStore } from "./db.ts";
import type { RiotClient, RiotMatch } from "./riot.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Few enough that no single player skews their own champions. */
const MATCHES_PER_PLAYER = 10;
/** Roughly one patch. */
const LOOKBACK_MS = 14 * DAY_MS;
const MASTER_PLAYERS_PER_SEED = 100;

/** Emerald has far more players than Diamond, so it gets more pages. */
const SEED_TIERS = [
  { tier: "EMERALD", pages: 3 },
  { tier: "DIAMOND", pages: 1 },
];
const DIVISIONS = ["I", "II", "III", "IV"];

const ROLE_BY_POSITION: Record<string, Role> = {
  TOP: "top",
  JUNGLE: "jungle",
  MIDDLE: "mid",
  BOTTOM: "bottom",
  UTILITY: "support",
};

export type CrawlClient = Pick<
  RiotClient,
  "leagueEntries" | "masterEntries" | "matchIds" | "match"
>;

/** Saves up to `target` new matches, calling `onMatch` after each one. */
export async function crawl(
  client: CrawlClient,
  store: MatchStore,
  target: number,
  onMatch: (saved: number) => void = () => {},
) {
  let newestPatch = store.patches()[0]?.patch;
  let saved = 0;

  while (saved < target) {
    const puuid = store.nextPlayer(Date.now() - DAY_MS);
    if (!puuid) {
      if ((await seedPlayers(client, store)) === 0) {
        // Past the end of the ladder, so start from the top next time.
        store.resetSeedPage();
        return;
      }
      continue;
    }

    const since = new Date(Date.now() - LOOKBACK_MS);
    for (const id of await client.matchIds(puuid, since, MATCHES_PER_PLAYER)) {
      let patch = store.patchOf(id);

      if (!patch) {
        const match = await client.match(id);
        if (!match) continue;
        const record = toRecord(match);
        store.saveMatch(record);
        patch = record.patch;
        if (!record.void) onMatch(++saved);
      }

      if (!newestPatch || comparePatches(patch, newestPatch) > 0) newestPatch = patch;
      // Ids are newest first, so the rest are from old patches too.
      if (comparePatches(patch, newestPatch) < 0) break;
      if (saved >= target) return;
    }
    store.markCrawled(puuid, Date.now());
  }
}

/** Queues another batch of Emerald+ players. Returns how many were new. */
async function seedPlayers(client: CrawlClient, store: MatchStore) {
  const round = store.nextSeedPage();
  const puuids: string[] = [];

  for (const { tier, pages } of SEED_TIERS) {
    for (const division of DIVISIONS) {
      for (let i = 1; i <= pages; i++) {
        const page = (round - 1) * pages + i;
        const entries = await client.leagueEntries(tier, division, page);
        puuids.push(...entries.filter((e) => !e.inactive).map((e) => e.puuid));
      }
    }
  }

  const masters = await client.masterEntries();
  const start = (round - 1) * MASTER_PLAYERS_PER_SEED;
  puuids.push(
    ...masters.slice(start, start + MASTER_PLAYERS_PER_SEED).map((e) => e.puuid),
  );

  return store.addPlayers(puuids);
}

export function toRecord({ metadata, info }: RiotMatch): MatchRecord {
  const isVoid =
    info.participants.some((p) => p.gameEndedInEarlySurrender) ||
    (info.endOfGameResult !== undefined && info.endOfGameResult !== "GameComplete");

  return {
    id: metadata.matchId,
    // "16.24.846.9498" is patch 16.24, build 846.9498.
    patch: info.gameVersion.split(".").slice(0, 2).join("."),
    startedAt: info.gameStartTimestamp,
    void: isVoid,
    // Riot leaves the position empty when it can't tell.
    picks: info.participants.flatMap(({ championId, teamPosition, win }) => {
      const role = ROLE_BY_POSITION[teamPosition];
      return role ? [{ championId, role, win }] : [];
    }),
    // -1 means the player skipped their ban.
    bans: info.teams.flatMap((team) =>
      team.bans.map((ban) => ban.championId).filter((id) => id > 0),
    ),
  };
}
