import type { SplitRun, SplitRunPage } from "@/lib/api";
import type { ToastTone } from "@/components/ui/toast";
import type { AttemptRecord } from "@/features/money-attempts/store";
import type { Evidence } from "@/features/money-attempts/use-money-attempt";

const PROCESSING = new Set(["processing", "pending", "retrying"]);
/** An allow-list. Only these count as money that went out. */
const ALLOCATED = new Set(["success", "successful", "succeeded", "completed", "allocated"]);
const NOT_THROUGH = new Set(["failed", "reversed", "declined", "cancelled", "canceled", "error"]);
const PARTIAL = new Set(["partially_completed", "partial", "partially_successful"]);

/** Splits a run's lines into allocated, still processing, didn't go through, status unknown and skipped. */
export function groupRunItems(run: SplitRun) {
  const processing = run.items.filter((item) => PROCESSING.has(item.status));
  const skipped = [...run.skipped, ...run.items.filter((item) => item.status === "skipped")];
  const allocated = run.items.filter((item) => ALLOCATED.has(item.status));
  const failed = run.items.filter((item) => NOT_THROUGH.has(item.status));
  const unknown = run.items.filter((item) => !PROCESSING.has(item.status) && !ALLOCATED.has(item.status) && !NOT_THROUGH.has(item.status) && item.status !== "skipped");
  return { allocated, processing, failed, unknown, skipped };
}

/** The run itself, or any of its transfers, can still change. */
export const isRunProcessing = (run: SplitRun) =>
  PROCESSING.has(run.status) || (run.counts.processing ?? 0) > 0 || run.items.some((item) => PROCESSING.has(item.status));

const isRunSettled = (run: SplitRun) =>
  !isRunProcessing(run) && (ALLOCATED.has(run.status) || NOT_THROUGH.has(run.status) || PARTIAL.has(run.status));

/** Title and toast for a Run Now answer, from its real status. Success tone only when everything completed. */
export function runOutcome(run: SplitRun): { title: string; toast: string; tone: ToastTone; intro: string } {
  const { failed, unknown } = groupRunItems(run);
  if (NOT_THROUGH.has(run.status)) {
    return { title: "Split Run didn't go through", toast: "Split Run didn't go through.", tone: "danger", intro: "This Split Run didn't go through. Here's what we know." };
  }
  if (PARTIAL.has(run.status) || (ALLOCATED.has(run.status) && failed.length + unknown.length > 0)) {
    return { title: "Split Run partially completed", toast: "Split Run partially completed. Check the details.", tone: "info", intro: "Here's what this Split Run did." };
  }
  if (isRunProcessing(run)) {
    return { title: "Split Run started", toast: "Split Run started. Some money is still on its way.", tone: "info", intro: "Here's what this Split Run has done so far." };
  }
  if (ALLOCATED.has(run.status)) {
    return { title: "Split Run finished", toast: "Split Run finished.", tone: "success", intro: "Here's what this Split Run did." };
  }
  return {
    title: "We couldn't confirm this Split Run",
    toast: "We couldn't confirm this Split Run. Check its details.",
    tone: "info",
    intro: "PaySplit didn't tell us how this Split Run ended. Check its details before you run another one.",
  };
}

/** A Split Run this recent always asks again, whoever started it. */
const RECENT_RUN_MS = 10 * 60_000;

/**
 * Does the history allow another Run Now without asking (ADR-0004)? Only when
 * its latest run is the one this browser last saw succeed, has a date, has
 * settled, and isn't recent. Run ids decide, so a wrong device clock can't
 * hide a run.
 */
export function reviewHistory(history: SplitRunPage | null, last: AttemptRecord | null, now: number): Evidence & { latest: SplitRun | null } {
  if (history === null) return { key: "unchecked", mustAsk: true, latestRunId: last?.runId ?? null, latest: null };
  const latest = history.runs[0] ?? null;
  const mustAsk =
    (latest?.id ?? null) !== (last?.runId ?? null) ||
    (last !== null && now - last.at < RECENT_RUN_MS) ||
    (latest !== null && (latest.createdAt === null || !isRunSettled(latest) || !(now - Date.parse(latest.createdAt) >= RECENT_RUN_MS)));
  return {
    key: history.runs.map((run) => `${run.id}:${run.status}`).join(","),
    mustAsk,
    latestRunId: latest?.id ?? last?.runId ?? null,
    latest,
  };
}
