import { setTimeout as sleep } from "node:timers/promises";
import type { RegionFilter } from "../src/lib/types.ts";
import { type Pool, REGION_ROUTES } from "./pools.ts";

const SOLO_QUEUE = "RANKED_SOLO_5x5";
export const SOLO_QUEUE_ID = 420;

const MAX_ATTEMPTS = 6;

/** Stay a little below the limits, to leave room for other calls. */
const LIMIT_SHARE = 0.9;

interface RateLimit {
  limit: number;
  seconds: number;
}

/** Development key limits. Replaced by whatever Riot's headers report. */
const DEFAULT_LIMITS: RateLimit[] = [
  { limit: 20, seconds: 1 },
  { limit: 100, seconds: 120 },
];

export interface LeagueEntry {
  puuid: string;
  inactive: boolean;
}

export interface RiotMatch {
  metadata: { matchId: string };
  info: {
    gameVersion: string;
    gameStartTimestamp: number;
    /** In seconds. */
    gameDuration: number;
    queueId: number;
    endOfGameResult?: string;
    participants: {
      championId: number;
      teamPosition: string;
      win: boolean;
      gameEndedInEarlySurrender: boolean;
      /** 0 for an empty slot. */
      item0: number;
      item1: number;
      item2: number;
      item3: number;
      item4: number;
      item5: number;
      /** The trinket. */
      item6: number;
      /** From the role's quest. For bot laners, this holds their boots. */
      roleBoundItem?: number;
      perks: {
        statPerks: { offense: number; flex: number; defense: number };
        styles: { description: string; selections: { perk: number }[] }[];
      };
      summoner1Id: number;
      summoner2Id: number;
      kills: number;
      deaths: number;
      assists: number;
      goldEarned: number;
      totalMinionsKilled: number;
      neutralMinionsKilled: number;
    }[];
    teams: { bans: { championId: number }[] }[];
  };
}

export class RiotKeyError extends Error {}

/** Keeps `LIMIT_SHARE` of each limit. */
export function withHeadroom(limits: RateLimit[]): RateLimit[] {
  return limits.map(({ limit, seconds }) => ({
    limit: Math.max(1, Math.floor(limit * LIMIT_SHARE)),
    seconds,
  }));
}

/** Parses Riot's "20:1,100:120" header: 20 per 1s and 100 per 120s. */
export function parseRateLimits(header: string): RateLimit[] {
  return header.split(",").map((part) => {
    const [limit, seconds] = part.split(":").map(Number);
    return { limit, seconds };
  });
}

/** How long to wait before another call fits inside every limit. */
export function msUntilSlot(calls: number[], limits: RateLimit[], now: number) {
  let wait = 0;
  for (const { limit, seconds } of limits) {
    // A slot opens once the limit-th most recent call leaves the window.
    const blocking = calls.at(-limit);
    if (blocking !== undefined) {
      wait = Math.max(wait, blocking + seconds * 1000 + 100 - now);
    }
  }
  return wait;
}

function platformHost(region: RegionFilter) {
  return `${REGION_ROUTES[region].platform.toLowerCase()}.api.riotgames.com`;
}

function clusterHost(region: RegionFilter) {
  return `${REGION_ROUTES[region].cluster}.api.riotgames.com`;
}

export class RiotClient {
  #key: string;
  #signal?: AbortSignal;
  /** Riot counts calls separately for each host. */
  #hosts = new Map<string, { limits: RateLimit[]; calls: number[] }>();

  constructor(key: string, signal?: AbortSignal) {
    this.#key = key;
    this.#signal = signal;
  }

  /** For Diamond and below. */
  async leagueEntries({ region, tier }: Pool, division: string, page: number) {
    const path = `/lol/league/v4/entries/${SOLO_QUEUE}/${tier}/${division}?page=${page}`;
    return (await this.#get<LeagueEntry[]>(platformHost(region), path)) ?? [];
  }

  /** For Master and above, which have no divisions or pages. */
  async apexEntries({ region, tier }: Pool) {
    const path = `/lol/league/v4/${tier.toLowerCase()}leagues/by-queue/${SOLO_QUEUE}`;
    const league = await this.#get<{ entries: LeagueEntry[] }>(platformHost(region), path);
    return league?.entries ?? [];
  }

  /** Newest first. */
  async matchIds(region: RegionFilter, puuid: string, startTime: Date, count: number) {
    const params = new URLSearchParams({
      queue: String(SOLO_QUEUE_ID),
      startTime: String(Math.floor(startTime.getTime() / 1000)),
      count: String(count),
    });
    const path = `/lol/match/v5/matches/by-puuid/${puuid}/ids?${params}`;
    return (await this.#get<string[]>(clusterHost(region), path)) ?? [];
  }

  match(region: RegionFilter, id: string) {
    return this.#get<RiotMatch>(clusterHost(region), `/lol/match/v5/matches/${id}`);
  }

  /** Resolves to null when Riot has no such resource. */
  async #get<T>(host: string, path: string): Promise<T | null> {
    let failure = "";

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      await this.#takeSlot(host);

      let res: Response;
      try {
        res = await fetch(`https://${host}${path}`, {
          headers: { "X-Riot-Token": this.#key },
          signal: AbortSignal.timeout(15_000),
        });
        this.#updateLimits(host, res.headers.get("x-app-rate-limit"));
        if (res.ok) return (await res.json()) as T;
      } catch (error) {
        failure = String(error);
        await this.#sleep(2 ** attempt * 1000);
        continue;
      }

      // Free the connection, since the error body is not needed.
      await res.body?.cancel();

      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) {
        throw new RiotKeyError(`Riot rejected the API key (${res.status})`);
      }
      if (res.status !== 429 && res.status < 500) {
        throw new Error(`Riot responded with ${res.status} for ${path.split("?")[0]}`);
      }

      failure = `status ${res.status}`;
      const retryAfter = Number(res.headers.get("retry-after"));
      await this.#sleep(retryAfter > 0 ? retryAfter * 1000 : 2 ** attempt * 1000);
    }

    throw new Error(`Riot request failed ${MAX_ATTEMPTS} times, last: ${failure}`);
  }

  async #takeSlot(host: string) {
    const state = this.#state(host);
    const wait = msUntilSlot(state.calls, state.limits, Date.now());
    if (wait > 0) await this.#sleep(wait);
    this.#signal?.throwIfAborted();

    state.calls.push(Date.now());
    const mostNeeded = Math.max(...state.limits.map(({ limit }) => limit));
    if (state.calls.length > mostNeeded) state.calls.shift();
  }

  #updateLimits(host: string, header: string | null) {
    if (header) this.#state(host).limits = withHeadroom(parseRateLimits(header));
  }

  #state(host: string) {
    let state = this.#hosts.get(host);
    if (!state) {
      state = { limits: withHeadroom(DEFAULT_LIMITS), calls: [] };
      this.#hosts.set(host, state);
    }
    return state;
  }

  #sleep(ms: number) {
    return sleep(ms, undefined, { signal: this.#signal });
  }
}
