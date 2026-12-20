import type { TierListData, TierListEntry } from "./types";

const MATCHES = 10_000;

const entries: Omit<TierListEntry, "games">[] = [
  { championId: "Yunara", name: "Yunara", role: "bottom", tier: "S", winRate: 52.41, pickRate: 18.32, banRate: 21.07 },
  { championId: "Heimerdinger", name: "Heimerdinger", role: "mid", tier: "S", winRate: 52.28, pickRate: 2.94, banRate: 3.61 },
  { championId: "Nunu", name: "Nunu & Willump", role: "jungle", tier: "S", winRate: 52.07, pickRate: 3.12, banRate: 1.84 },
  { championId: "LeeSin", name: "Lee Sin", role: "jungle", tier: "S", winRate: 51.96, pickRate: 19.48, banRate: 16.2 },
  { championId: "Ahri", name: "Ahri", role: "mid", tier: "S", winRate: 51.88, pickRate: 12.75, banRate: 8.43 },
  { championId: "Thresh", name: "Thresh", role: "support", tier: "S", winRate: 51.73, pickRate: 14.06, banRate: 7.92 },
  { championId: "Jinx", name: "Jinx", role: "bottom", tier: "A", winRate: 51.52, pickRate: 15.21, banRate: 5.38 },
  { championId: "Ambessa", name: "Ambessa", role: "top", tier: "A", winRate: 51.4, pickRate: 8.87, banRate: 17.64 },
  { championId: "Viego", name: "Viego", role: "jungle", tier: "A", winRate: 51.27, pickRate: 11.93, banRate: 6.15 },
  { championId: "Nautilus", name: "Nautilus", role: "support", tier: "A", winRate: 51.1, pickRate: 12.38, banRate: 13.7 },
  { championId: "Syndra", name: "Syndra", role: "mid", tier: "A", winRate: 51.04, pickRate: 7.66, banRate: 5.29 },
  { championId: "Kaisa", name: "Kai'Sa", role: "bottom", tier: "B", winRate: 50.72, pickRate: 17.9, banRate: 4.11 },
  { championId: "Camille", name: "Camille", role: "top", tier: "B", winRate: 50.63, pickRate: 5.48, banRate: 6.87 },
  { championId: "MonkeyKing", name: "Wukong", role: "jungle", tier: "B", winRate: 50.49, pickRate: 4.72, banRate: 2.36 },
  { championId: "Lulu", name: "Lulu", role: "support", tier: "B", winRate: 50.31, pickRate: 8.15, banRate: 6.02 },
  { championId: "Viktor", name: "Viktor", role: "mid", tier: "B", winRate: 50.18, pickRate: 7.09, banRate: 4.75 },
  { championId: "Garen", name: "Garen", role: "top", tier: "C", winRate: 49.82, pickRate: 6.31, banRate: 5.94 },
  { championId: "Ezreal", name: "Ezreal", role: "bottom", tier: "C", winRate: 49.57, pickRate: 16.44, banRate: 2.18 },
  { championId: "Yone", name: "Yone", role: "mid", tier: "C", winRate: 49.36, pickRate: 9.27, banRate: 12.83 },
  { championId: "Nidalee", name: "Nidalee", role: "jungle", tier: "D", winRate: 48.61, pickRate: 3.85, banRate: 2.47 },
  { championId: "Pyke", name: "Pyke", role: "support", tier: "D", winRate: 48.29, pickRate: 5.13, banRate: 9.56 },
];

/** Made-up numbers, shown until the crawler has run. */
export const sampleTierList: TierListData = {
  patch: "16.24",
  rank: "emerald+",
  region: "na",
  matches: MATCHES,
  minGames: 100,
  updatedAt: "2026-12-01T00:00:00.000Z",
  entries: entries.map((entry) => ({
    ...entry,
    games: Math.round((entry.pickRate / 100) * MATCHES),
  })),
};
