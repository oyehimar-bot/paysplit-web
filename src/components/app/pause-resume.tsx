"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

type Next = "active" | "paused";

/** Pause or Resume. A status we don't know shows both, so nothing depends on a guess. */
export function PauseResume({ name, status, saving, onSet, variant = "ghost", size = "sm" }: {
  name: string;
  status: Next | "unknown";
  /** The status being saved now, if any. */
  saving: Next | null;
  onSet: (next: Next) => void;
  variant?: "ghost" | "secondary";
  size?: "sm" | "md";
}) {
  const group = useRef<HTMLSpanElement>(null);
  const used = useRef(false);

  // Once the status is known, one of the two buttons goes: keep focus on the one that stays.
  useEffect(() => {
    if (!used.current || status === "unknown") return;
    used.current = false;
    if (!document.activeElement || document.activeElement === document.body) group.current?.querySelector("button")?.focus();
  }, [status]);

  return (
    <span ref={group} className="inline-flex gap-1">
      {(["paused", "active"] as const).filter((next) => next !== status).map((next, position) => {
        const action = next === "paused" ? "Pause" : "Resume";
        return (
          <Button
            key={position}
            size={size}
            variant={variant}
            aria-label={`${action} ${name}`}
            loading={saving === next}
            loadingLabel="Saving…"
            disabled={saving !== null && saving !== next}
            onClick={() => {
              used.current = status === "unknown";
              onSet(next);
            }}
          >
            {action}
          </Button>
        );
      })}
    </span>
  );
}
