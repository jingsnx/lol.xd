"use client";

import { createContext, use, useState, type ReactNode } from "react";

interface SearchState {
  query: string;
  setQuery: (query: string) => void;
}

const SearchContext = createContext<SearchState | null>(null);

/** Shares the header's search text with whichever page is showing. */
export function SearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  return <SearchContext value={{ query, setQuery }}>{children}</SearchContext>;
}

export function useSearch(): SearchState {
  const state = use(SearchContext);
  if (!state) throw new Error("useSearch must be used inside SearchProvider");
  return state;
}
