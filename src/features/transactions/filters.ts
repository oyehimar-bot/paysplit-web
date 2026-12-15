"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  TRANSACTION_DIRECTIONS,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  transactionQuery,
  type TransactionFilters,
} from "@/lib/api";

export const NO_FILTERS: TransactionFilters = { type: "all", direction: "all", status: "all", search: "", from: "", to: "" };
export const MAX_SEARCH = 100;
const DEBOUNCE_MS = 400;

type TextFilters = Pick<TransactionFilters, "search" | "from" | "to">;
interface ListState {
  filters: TransactionFilters;
  page: number;
}

const oneOf = <T extends string>(allowed: readonly T[], value: string | null, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

/** A real calendar day as YYYY-MM-DD ("2026-02-31" is not one). */
function isDay(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function dateRangeError({ from, to }: Pick<TextFilters, "from" | "to">): string | null {
  for (const day of [from, to]) if (day && (!isDay(day) || day < "2000-01-01")) return "Enter a full date, from the year 2000 on.";
  return from && to && from > to ? "The start date must be on or before the end date." : null;
}

/**
 * Search text can be a name or an account number, so it never goes into the address
 * bar (web server logs, browser history, shared links): `history.state` keeps it for a
 * reload and the Back button. It belongs to one query string, so a link to other
 * filters starts with an empty search. `?search=` from old links is ignored.
 */
const SEARCH_STATE = "paysplitSearch";
const normalQuery = (query: string) => {
  const params = new URLSearchParams(query);
  params.delete("search");
  return params.toString();
};

function rememberedSearch(query: string): string {
  const kept = (window.history.state as Record<string, unknown> | null)?.[SEARCH_STATE] as { query?: unknown; text?: unknown } | undefined;
  return kept?.query === query && typeof kept.text === "string" ? kept.text.trim().slice(0, MAX_SEARCH) : "";
}

/** The whole list state for this history entry. Browser only. */
function readListState(params: URLSearchParams): ListState {
  const state = parseListState(params);
  return { ...state, filters: { ...state.filters, search: rememberedSearch(normalQuery(params.toString())) } };
}

/** Anything in the address bar that isn't an allowed value is ignored, never sent to the API. */
export function parseListState(params: URLSearchParams): ListState {
  const range = { from: params.get("from") ?? "", to: params.get("to") ?? "" };
  const page = params.get("page") ?? "";
  return {
    filters: {
      type: oneOf(TRANSACTION_TYPES, params.get("type"), "all"),
      direction: oneOf(TRANSACTION_DIRECTIONS, params.get("direction"), "all"),
      status: oneOf(["all", ...TRANSACTION_STATUSES] as const, params.get("status"), "all"),
      search: "",
      ...(dateRangeError(range) ? { from: "", to: "" } : range),
    },
    page: /^[1-9]\d{0,4}$/.test(page) ? Number(page) : 1,
  };
}

/** Everything except the search text. */
export function listStateQuery({ filters, page }: ListState): string {
  const query = transactionQuery({ ...filters, search: "" });
  return page > 1 ? `${query}${query ? "&" : "?"}page=${page}` : query;
}

const textOf = ({ search, from, to }: TransactionFilters): TextFilters => ({ search, from, to });

/**
 * Filters live in React state and are mirrored to the address bar (the search text to
 * `history.state`), so a reload or the Back button brings the same list back. Text and dates wait
 * for a short pause in typing; everything else applies at once.
 */
export function useTransactionFilters() {
  const params = useSearchParams();
  const urlKey = params.toString();
  const [state, setState] = useState(() => readListState(params));
  const [draft, setDraft] = useState<TextFilters>(() => textOf(state.filters));
  const [dateError, setDateError] = useState<string | null>(null);
  const [seenUrl, setSeenUrl] = useState(urlKey);
  /** The URL we wrote ourselves and haven't seen come back yet. */
  const [written, setWritten] = useState<string | null>(null);

  if (urlKey !== seenUrl) {
    setSeenUrl(urlKey);
    if (written === null) {
      // Someone else changed the URL (e.g. the Transactions link in the nav): follow it.
      const next = readListState(params);
      setState(next);
      setDraft(textOf(next.filters));
      setDateError(null);
    } else if (urlKey === written) {
      setWritten(null);
    }
  }

  const apply = (next: ListState) => {
    const query = listStateQuery(next);
    const key = new URLSearchParams(query).toString();
    setState(next);
    setWritten(key === urlKey ? null : key);
    // Next's router adds its own fields and keeps ours.
    window.history.replaceState(next.filters.search ? { [SEARCH_STATE]: { query: key, text: next.filters.search } } : null, "", `${window.location.pathname}${query}`);
  };

  const trimmed: TextFilters = { ...draft, search: draft.search.trim() };
  const draftPending = (["search", "from", "to"] as const).some((key) => trimmed[key] !== state.filters[key]);
  const draftError = dateRangeError(draft);

  /** Apply typed text and dates now (Enter, or after the pause). */
  const commitDraft = () => {
    setDateError(draftError);
    if (!draftError && draftPending) apply({ filters: { ...state.filters, ...trimmed }, page: 1 });
  };

  useEffect(() => {
    // An old link: take the search text out of the address bar and this history entry.
    const here = new URLSearchParams(window.location.search);
    if (!here.has("search")) return;
    here.delete("search");
    window.history.replaceState(null, "", `${window.location.pathname}${here.size > 0 ? `?${here}` : ""}`);
  }, []);

  useEffect(() => {
    if (!draftPending) return;
    const timer = window.setTimeout(commitDraft, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart the pause only when the text or the list changes
  }, [draft, state]);

  return {
    filters: state.filters,
    page: state.page,
    draft,
    dateError,
    /** What is typed isn't what is listed yet. */
    draftPending,
    active: transactionQuery(state.filters) !== "",
    setDraft: (patch: Partial<TextFilters>) => {
      setDraft((current) => ({ ...current, ...patch }));
      setDateError(null);
    },
    commitDraft,
    setFilter: (patch: Partial<Pick<TransactionFilters, "type" | "direction" | "status">>) =>
      apply({ filters: { ...state.filters, ...(draftError ? {} : trimmed), ...patch }, page: 1 }),
    setPage: (page: number) => apply({ ...state, page }),
    clear: () => {
      setDraft(textOf(NO_FILTERS));
      setDateError(null);
      apply({ filters: NO_FILTERS, page: 1 });
    },
  };
}
