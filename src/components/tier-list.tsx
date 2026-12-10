"use client";

import Image from "next/image";
import { useState } from "react";
import { championIconUrl } from "@/lib/ddragon-url";
import { ROLES, type RoleFilter, type TierListEntry } from "@/lib/types";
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
  { label: "Name", width: "w-[24%] md:w-[35%]" },
  { label: "Tier", width: "w-[10%] md:w-[11.5%]" },
  { label: "Win", width: "w-[13%] md:w-[11%]" },
  { label: "Pick", width: "w-[13%] md:w-[10.5%]" },
  { label: "Ban", width: "w-[13%] md:w-[10%]" },
  { label: "Role", width: "w-[11%] md:w-[10.5%]" },
];

/** Ignores case, spaces and punctuation, so "kaisa" finds "Kai'Sa". */
function normalize(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function TierList({
  entries,
  version,
}: {
  entries: TierListEntry[];
  version: string;
}) {
  const [role, setRole] = useState<RoleFilter>("all");
  const { query } = useSearch();

  const search = normalize(query);
  const visible = entries.filter(
    (entry) =>
      (role === "all" || entry.role === role) &&
      normalize(entry.name).includes(search),
  );

  return (
    <section id="tier-list" aria-label="Tier list">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-panel px-4 py-3 sm:flex-nowrap lg:min-h-[83px]">
        <div role="group" aria-label="Filter by role" className="flex w-full justify-center gap-1 sm:w-auto lg:gap-3">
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

        {/* TODO: make these dropdowns once there is data to filter by. */}
        <div className="flex flex-1 items-center justify-around gap-4 text-lg font-medium text-ink-soft md:text-2xl lg:text-[32px]">
          <span>Emerald+</span>
          <span className="text-sm leading-tight md:text-base lg:text-2xl lg:leading-6">
            Ranked
            <br />
            Solo/Duo
          </span>
          <span>Global</span>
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
                <td>
                  <RoleIcon role={entry.role} className="mx-auto size-8 md:size-[58px]" />
                  <span className="sr-only">{ROLE_LABELS[entry.role]}</span>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr className="h-[89px] bg-row">
                <td colSpan={COLUMNS.length} className="text-ink-muted">
                  No champions found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-4 text-sm text-ink-soft">
        Sample data: these stats are placeholders.
      </p>
    </section>
  );
}

function formatRate(rate: number) {
  return (
    <>
      {rate.toFixed(2)}
      <span className="ml-0.5 text-sm text-ink-muted">%</span>
    </>
  );
}
