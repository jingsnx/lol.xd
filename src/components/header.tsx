"use client";

import Link from "next/link";
import { useSearch } from "./search-context";

const linkClass = "transition-colors hover:text-white";

export function Header() {
  const { query, setQuery } = useSearch();

  return (
    <header className="bg-panel font-nav">
      <div className="mx-auto flex max-w-[1304px] flex-wrap items-center justify-between gap-x-8 gap-y-3 px-4 py-3 lg:h-[75px] lg:flex-nowrap lg:py-0 xl:px-6">
        <div className="flex items-center gap-4 sm:contents">
          <Link href="/" className="shrink-0 text-2xl min-[360px]:text-3xl sm:text-4xl lg:text-5xl" aria-label="LoL.XD home">
            <span className="text-brand">LoL</span>.
            <span className="text-accent">XD</span>
          </Link>

          <nav className="flex gap-3 text-sm font-semibold whitespace-nowrap text-ink-soft min-[400px]:text-base sm:gap-4 sm:text-xl lg:gap-6 xl:text-[29px]">
            <Link href="/" className={linkClass}>
              Home
            </Link>
            {/* TODO: turn into a link once /champions exists. */}
            <span title="Coming soon" className="cursor-not-allowed">
              Champions
            </span>
            <Link href="/#tier-list" className={linkClass}>
              Tier List
            </Link>
          </nav>
        </div>

        <label className="flex h-[50px] w-full items-center gap-2 rounded-2xl bg-ink px-4 text-panel focus-within:ring-2 focus-within:ring-accent lg:w-[478px] lg:shrink">
          <svg
            viewBox="0 0 24 24"
            className="size-7 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden
          >
            <circle cx="9.5" cy="9.5" r="6.5" />
            <path d="m14.5 14.5 7 7" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Champion Builds"
            aria-label="Search champions"
            className="w-full min-w-0 bg-transparent text-xl outline-none placeholder:text-[#777082]"
          />
        </label>
      </div>
    </header>
  );
}
