"use client";

import { useMutation } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useMe } from "@/lib/auth/queries";
import { canRemember, readAttempt, readLastConfirmed, sendTracked, snapshot, subscribe, type AttemptRecord, type MoneyAction } from "./store";

/** What the Customer can see before sending. When `key` changes, an earlier confirmation no longer counts. */
export interface Evidence {
  key: string;
  mustAsk: boolean;
  latestRunId: string | null;
}

/** Who is acting, and what this browser remembers about the action. Follows other tabs. */
export function useAttemptRecords(action: MoneyAction) {
  const me = useMe();
  const customerId = me.data?.user.id ?? null;
  const stored = useSyncExternalStore(subscribe, () => snapshot(customerId, action), () => "|");
  return useMemo(
    () => ({
      customerId,
      loading: me.isLoading,
      unconfirmed: stored === "|" ? null : readAttempt(customerId, action),
      lastConfirmed: stored === "|" ? null : readLastConfirmed(customerId, action),
    }),
    [customerId, me.isLoading, stored, action],
  );
}

const signature = (attempt: AttemptRecord | null, evidence: Evidence, unsaved: boolean) => `${attempt?.raw ?? ""}|${evidence.key}|${unsaved}`;

/**
 * The one way to send a money request (ADR-0004), used by Run Now and Move:
 * remembers the attempt, asks before a possible repeat, checks again on click,
 * sends at most one at a time, and never queues or retries.
 */
export function useMoneyAttempt<V, T>({ action, records, evidence, recheck, send, runIdOf, onSettled }: {
  action: MoneyAction;
  records: ReturnType<typeof useAttemptRecords>;
  evidence: Evidence;
  /** Reads the facts again on click. Must resolve (with `mustAsk`) when the check fails. */
  recheck?: () => Promise<Evidence>;
  send: (variables: V) => Promise<T>;
  runIdOf?: (result: T) => string;
  onSettled: () => void;
}) {
  const { customerId, unconfirmed } = records;
  const [phase, setPhase] = useState<"idle" | "checking" | "sending">("idle");
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  /** Counts the times a click ended in a question, so the tick box can take focus. */
  const [asked, setAsked] = useState(0);
  /** This browser can't save the marker. Checked on every click, and said before anything is sent. Kept on close, so reopening asks once. */
  const [unsaved, setUnsaved] = useState(false);
  // Synchronous guards: state only changes on the next render.
  const inFlight = useRef(false);
  const turn = useRef(0);

  const mutation = useMutation({
    networkMode: "always", // offline must fail now, never send itself on reconnect
    retry: false,
    mutationFn: ({ variables, latestRunId }: { variables: V; latestRunId: string | null }) =>
      sendTracked({ customerId, action, latestRunId }, () => send(variables), runIdOf),
    onSettled,
  });

  // Leaving the page during the check must not send anything afterwards.
  useEffect(() => {
    const turns = turn;
    return () => { turns.current += 1; };
  }, []);

  const currentKey = signature(unconfirmed, evidence, unsaved);
  const needsConfirm = unconfirmed !== null || evidence.mustAsk || unsaved;
  const confirmed = confirmedKey === currentKey;

  /** Resolves with the result, or null when nothing was sent or it failed (see `error`). */
  const start = async (variables: V): Promise<T | null> => {
    if (inFlight.current || records.loading) return null;
    inFlight.current = true;
    const mine = ++turn.current;
    try {
      let fresh = evidence;
      if (recheck) {
        setPhase("checking");
        fresh = await recheck();
        if (turn.current !== mine) return null;
      }
      const attempt = readAttempt(customerId, action);
      const cannotSave = !canRemember();
      setUnsaved(cannotSave);
      if ((attempt !== null || fresh.mustAsk || cannotSave) && confirmedKey !== signature(attempt, fresh, cannotSave)) {
        setAsked((count) => count + 1);
        return null;
      }
      setConfirmedKey(null);
      setPhase("sending");
      return await mutation.mutateAsync({ variables, latestRunId: fresh.latestRunId });
    } catch {
      if (turn.current === mine) setAsked((count) => count + 1);
      return null;
    } finally {
      if (turn.current === mine) {
        inFlight.current = false;
        setPhase("idle");
      }
    }
  };

  /** Closes the form. The saved attempt stays. Don't call while sending. */
  const reset = () => {
    turn.current += 1;
    inFlight.current = false;
    setPhase("idle");
    setConfirmedKey(null);
    setAsked(0);
    mutation.reset();
  };

  return {
    start,
    reset,
    phase,
    needsConfirm,
    confirmed,
    setConfirmed: (next: boolean) => setConfirmedKey(next ? currentKey : null),
    asked,
    unsaved,
    /** A request with an unknown outcome, from this tab or any other. Hidden while this one is being sent. */
    unconfirmed: phase === "sending" ? null : unconfirmed,
    data: mutation.data,
    /** Only a documented refusal: anything else shows as `unconfirmed`. */
    error: mutation.error,
  };
}
