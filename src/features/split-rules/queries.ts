"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  createSplitRule,
  deleteSplitRule,
  getSplitRule,
  getSplitRuleSummary,
  getSplitRun,
  getSplitRules,
  getSplitRuns,
  updateSplitRule,
  type SplitRule,
  type UpdateSplitRuleDto,
} from "@/lib/api";
import type { PriorityChange } from "./logic";
import { readLastConfirmed } from "@/features/money-attempts/store";
import { isRunProcessing, reviewHistory } from "./run-status";

export const splitKeys = {
  rules: ["split-rules", "list"] as const,
  rule: (id: string) => ["split-rules", "detail", id] as const,
  summary: ["split-rules", "summary"] as const,
  runs: (page: number) => ["split-runs", "list", page] as const,
  run: (id: string) => ["split-runs", "detail", id] as const,
};

export const RUNS_PAGE_SIZE = 10;

export const useSplitRules = () => useQuery({ queryKey: splitKeys.rules, queryFn: ({ signal }) => getSplitRules(signal) });
export const useSplitRule = (id: string) => useQuery({ queryKey: splitKeys.rule(id), queryFn: ({ signal }) => getSplitRule(id, signal), enabled: Boolean(id) });
export const useSplitRuleSummary = () => useQuery({ queryKey: splitKeys.summary, queryFn: ({ signal }) => getSplitRuleSummary(signal) });

const runsQuery = (page: number) => ({
  queryKey: splitKeys.runs(page),
  queryFn: ({ signal }: { signal: AbortSignal }) => getSplitRuns(page, RUNS_PAGE_SIZE, signal),
  // ADR-0004: offline, this must fail ("couldn't check"), not wait with old data on screen.
  networkMode: "always" as const,
});

/** After this many quick checks, slow down. */
const FAST_POLLS = 20;
/** Keeps asking only while something can still change. */
const pollWhile = (processing: boolean | undefined, updates: number) => (processing ? (updates > FAST_POLLS ? 60_000 : 15_000) : false);

export const useSplitRuns = (page: number, { poll = false }: { poll?: boolean } = {}) =>
  useQuery({
    ...runsQuery(page),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => poll && pollWhile(query.state.data?.runs.some(isRunProcessing), query.state.dataUpdateCount),
  });

export const useSplitRun = (id: string) =>
  useQuery({
    queryKey: splitKeys.run(id),
    queryFn: ({ signal }) => getSplitRun(id, signal),
    enabled: Boolean(id),
    refetchInterval: (query) => pollWhile(query.state.data && isRunProcessing(query.state.data), query.state.dataUpdateCount),
  });

/** Reads the newest history straight from the API and judges it. An unreadable history means "ask". */
export async function recheckHistory(client: QueryClient, customerId: string | null) {
  const history = await client.fetchQuery({ ...runsQuery(1), staleTime: 0, retry: false }).catch(() => null);
  return reviewHistory(history, readLastConfirmed(customerId, "split-run"), Date.now());
}

/** Everything a Split Rule touches: its list, the summary, Destinations and the dashboard. */
export function invalidateSplitRules(client: QueryClient) {
  for (const key of [["split-rules"], ["wallets"], ["beneficiaries"], ["dashboard"], ["setup", "progress"]]) {
    void client.invalidateQueries({ queryKey: key });
  }
}

/** A Split Run moves money: every balance source refreshes together. */
export function invalidateAfterRun(client: QueryClient) {
  invalidateSplitRules(client);
  for (const key of [["split-runs"], ["salary-account"], ["transactions"], ["notifications"]]) {
    void client.invalidateQueries({ queryKey: key });
  }
}

export function useCreateSplitRule() {
  const client = useQueryClient();
  return useMutation({ mutationFn: createSplitRule, onSuccess: () => invalidateSplitRules(client) });
}

export function useUpdateSplitRule() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateSplitRuleDto }) => updateSplitRule(id, dto),
    onSuccess: () => invalidateSplitRules(client),
  });
}

export function useDeleteSplitRule() {
  const client = useQueryClient();
  return useMutation({ mutationFn: deleteSplitRule, onSuccess: () => invalidateSplitRules(client) });
}

/** Thrown when a reorder failed and putting the earlier PATCHes back also failed. */
export class ReorderRollbackError extends Error {
  constructor(readonly original: unknown) {
    super("Reorder rollback failed");
    this.name = "ReorderRollbackError";
  }
}

/**
 * Optimistic reorder: the list shows the new order at once, PATCHes run one at
 * a time, and on any failure the successful ones are put back (best effort)
 * and the cached list is restored before the error is rethrown.
 */
export function useReorderSplitRules() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ changes }: { order: SplitRule[]; changes: PriorityChange[] }) => {
      const done: PriorityChange[] = [];
      try {
        for (const change of changes) {
          await updateSplitRule(change.id, { priority: change.priority });
          done.push(change);
        }
      } catch (error) {
        let rollbackFailed = false;
        for (const change of done.reverse()) {
          await updateSplitRule(change.id, { priority: change.previous }).catch(() => { rollbackFailed = true; });
        }
        throw rollbackFailed ? new ReorderRollbackError(error) : error;
      }
    },
    onMutate: async ({ order }) => {
      await client.cancelQueries({ queryKey: splitKeys.rules });
      const previous = client.getQueryData<SplitRule[]>(splitKeys.rules);
      client.setQueryData<SplitRule[]>(splitKeys.rules, (rules) => {
        if (!rules) return rules;
        const priorities = new Map(order.map((rule) => [rule.id, rule.priority]));
        return rules
          .map((rule) => (priorities.has(rule.id) ? { ...rule, priority: priorities.get(rule.id)! } : rule))
          .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
      });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) client.setQueryData(splitKeys.rules, context.previous);
    },
    onSettled: () => invalidateSplitRules(client),
  });
}
