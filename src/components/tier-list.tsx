"use client";

import Image from "next/image";
import { useState } from "react";
import { championIconUrl, formatPatch } from "@/lib/ddragon-url";
import {
  RANK_FILTERS,
  REGION_FILTERS,
  ROLES,
  type RankFilter,
  type RegionFilter,
  type RoleFilter,
  type TierListData,
} from "@/lib/types";
import { FilterSelect } from "./filter-select";
import { RoleIcon } from "./role-icon";
import { useSearch } from "./search-context";

const ROLE_FILTERS: RoleFilter[] = ["all", ...ROLES];

const ROLE_LABELS: Record<RoleFilter, string> = {
  all: "All roles",
  top: "Top",
  jungle: "Jungle",
  mid: "Mid",
  bottom: "Bottom",
  support: "Support",
};

const COLUMNS = [
  { label: "Icon", width: "w-[16%] md:w-[11.5%]" },
  { label: "Name", width: "w-[24%] md:w-[25%] lg:w-[26%]" },
  { label: "Tier", width: "w-[10%] md:w-[11.5%]" },
  { label: "Win", width: "w-[13%] md:w-[11%]" },
  { label: "Pick", width: "w-[13%] md:w-[10.5%]" },
  { label: "Ban", width: "w-[13%] md:w-[10%]" },
  // Hidden on phones, where there is no room for it.
  { label: "Games", width: "hidden md:table-cell md:w-[10%] lg:w-[9%]" },
  { label: "Role", width: "w-[11%] md:w-[10.5%]" },
];

/** Ignores case, spaces and punctuation, so "kaisa" finds "Kai'Sa". */
function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Null when there are no stats yet. */
type LoadedList = TierListData | null | "loading" | "failed";

function listKey(region: RegionFilter, rank: RankFilter) {
  return new URLSearchParams({ region, rank }).toString();
}

export function TierList({
  initialList,
  isSample,
  version,
}: {
  initialList: TierListData;
  isSample: boolean;
  version: string;
}) {
  const [role, setRole] = useState<RoleFilter>("all");
  const [rank, setRank] = useState(initialList.rank);
  const [region, setRegion] = useState(initialList.region);
  const [lists, setLists] = useState<Record<string, LoadedList>>({
    [listKey(initialList.region, initialList.rank)]: initialList,
  });
  const { query } = useSearch();

  async function show(nextRegion: RegionFilter, nextRank: RankFilter) {
    setRegion(nextRegion);
    setRank(nextRank);

    const key = listKey(nextRegion, nextRank);
    if (key in lists && lists[key] !== "failed") return;
    setLists((current) => ({ ...current, [key]: "loading" }));
    let loaded: LoadedList;
    try {
      const res = await fetch(`/api/tier-list?${key}`);
      loaded = res.ok ? await res.json() : "failed";
    } catch {
      loaded = "failed";
    }
    setLists((current) => ({ ...current, [key]: loaded }));
  }

  const loaded = lists[listKey(region, rank)];
  const list = typeof loaded === "string" ? null : loaded;
  const search = normalize(query);
  const visible = (list?.entries ?? []).filter(
    (entry) =>
      (role === "all" || entry.role === role) &&
      normalize(entry.name).includes(search),
  );

  return (
    <section id="tier-list" aria-label="Tier list">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-panel px-4 py-3 lg:min-h-[83px] lg:flex-nowrap">
        <div role="group" aria-label="Filter by role" className="flex w-full justify-center gap-1 lg:w-auto lg:gap-3">
          {ROLE_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              aria-pressed={role === filter}
              aria-label={ROLE_LABELS[filter]}
              title={ROLE_LABELS[filter]}
              onClick={() => setRole(filter)}
              className={`grid size-11 cursor-pointer place-items-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-accent lg:size-[60px] ${
                role === filter ? "bg-accent" : "hover:bg-row"
              }`}
            >
              <RoleIcon role={filter} className="size-9 lg:size-[56px]" />
            </button>
          ))}
        </div>

        <div className="flex flex-1 flex-wrap items-center justify-around gap-2 text-lg font-medium text-ink-soft md:text-2xl lg:flex-nowrap xl:text-[32px]">
          <FilterSelect
            label="Rank"
            value={rank}
            options={RANK_FILTERS}
            onChange={(value) => show(region, value)}
          />
          <span className="text-sm leading-tight md:text-base lg:text-2xl lg:leading-6">
            Ranked
            <br />
            Solo/Duo
          </span>
          <FilterSelect
            label="Region"
            value={region}
            options={REGION_FILTERS}
            onChange={(value) => show(value, rank)}
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl bg-panel">
        <table className="w-full table-fixed text-xs sm:text-base md:text-2xl">
          <thead>
            <tr className="h-[50px]">
              {COLUMNS.map(({ label, width }) => (
                <th key={label} scope="col" className={`font-normal ${width}`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((entry) => (
              <tr
                key={`${entry.championId}-${entry.role}`}
                className="h-16 odd:bg-row md:h-[89px]"
              >
                <td>
                  {/* Scaled up to crop the black border in Riot's icons. */}
                  <div className="mx-auto size-11 overflow-hidden rounded-md md:size-[75px] md:rounded-[10px]">
                    <Image
                      src={championIconUrl(version, entry.championId)}
                      alt=""
                      width={120}
                      height={120}
                      className="size-full scale-[1.15]"
                    />
                  </div>
                </td>
                <td>{entry.name}</td>
                <td>{entry.tier}</td>
                <td className="tabular-nums">{formatRate(entry.winRate)}</td>
                <td className="tabular-nums">{formatRate(entry.pickRate)}</td>
                <td className="tabular-nums">{formatRate(entry.banRate)}</td>
                <td className="hidden tabular-nums md:table-cell">
                  {entry.games.toLocaleString("en-US")}
                </td>
                <td>
                  <RoleIcon role={entry.role} className="mx-auto size-8 md:size-[58px]" />
                  <span className="sr-only">{ROLE_LABELS[entry.role]}</span>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr className="h-[89px] bg-row">
                <td colSpan={COLUMNS.length} className="text-ink-muted">
                  {emptyMessage(loaded, region, rank)}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {list && (
        <p className="mt-4 text-sm text-ink-soft">
          {isSample ? "Sample data: these stats are placeholders." : describe(list)}
        </p>
      )}
    </section>
  );
}

function emptyMessage(loaded: LoadedList, region: RegionFilter, rank: RankFilter) {
  if (loaded === "loading") return "Loading…";
  if (loaded === "failed") return "Couldn't load these stats";
  if (loaded) return "No champions found";
  return `No stats yet for ${labelOf(RANK_FILTERS, rank)} in ${labelOf(REGION_FILTERS, region)}`;
}

function describe({ patch, matches, minGames, updatedAt }: TierListData) {
  const date = new Date(updatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `Based on ${matches.toLocaleString("en-US")} matches on patch ${formatPatch(patch)}, updated ${date}. Champions with under ${minGames} games in a role are hidden.`;
}

function labelOf(options: readonly { value: string; label: string }[], value: string) {
  return options.find((option) => option.value === value)?.label;
}

function formatRate(rate: number) {
  return (
    <>
      {rate.toFixed(2)}
      <span className="ml-0.5 text-sm text-ink-muted">%</span>
    </>
  );
}
