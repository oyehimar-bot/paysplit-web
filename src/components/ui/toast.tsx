"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, XIcon } from "./icons";

/**
 * Toast: inverse surface, bottom-centre above the bottom
 * nav on mobile, bottom-right on desktop. Success/info auto-dismiss after
 * --toast-duration-ms (6s) and pause while hovered or focused; errors stay
 * until dismissed. Announcements go through two live regions that are always
 * mounted, so screen readers hear them reliably. When the list would cover the
 * focused control it moves to the top of the screen (WCAG 2.4.11).
 */

export type ToastTone = "success" | "info" | "danger";

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastApi {
  show: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastApi | null>(null);
const NOOP: ToastApi = { show: () => undefined };
const DURATION_MS = 6000;

/** Falls back to a no-op so isolated component tests need no provider. */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP;
}

const ICONS = { success: CircleCheckIcon, info: InfoIcon, danger: CircleAlertIcon } as const;

const overlaps = (a: DOMRect, b: Pick<DOMRect, "top" | "bottom" | "left" | "right">) =>
  a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left;

/** Keep the list off `focused`: flip between bottom and top, unless it would be in the way there too. */
function placeClearOf(list: HTMLElement, focused: Element | null) {
  if (!focused || focused === document.body || list.contains(focused) || list.childElementCount === 0) return;
  const here = list.getBoundingClientRect();
  const box = focused.getBoundingClientRect();
  if (!overlaps(box, here)) return;
  const before = list.dataset.place;
  list.dataset.place = before === "top" ? "bottom" : "top";
  if (overlaps(box, list.getBoundingClientRect())) list.dataset.place = before ?? "bottom";
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [politeText, setPoliteText] = useState("");
  const [alertText, setAlertText] = useState("");
  const nextId = useRef(1);
  const listRef = useRef<HTMLOListElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (toasts.length === 0) {
      delete list.dataset.place;
      return;
    }
    placeClearOf(list, document.activeElement);
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && !list.contains(event.target)) lastFocus.current = event.target;
      placeClearOf(list, document.activeElement);
    };
    if (document.activeElement instanceof HTMLElement && !list.contains(document.activeElement)) lastFocus.current = document.activeElement;
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [toasts]);

  const dismiss = useCallback((id: number) => setToasts((items) => items.filter((item) => item.id !== id)), []);
  const show = useCallback((message: string, tone: ToastTone = "success") => {
    const id = nextId.current++;
    // An invisible difference, so the same message twice in a row is announced twice.
    const spoken = (last: string) => (last === message ? `${message}\u00A0` : message);
    setToasts((items) => [...items.slice(-2), { id, tone, message }]);
    if (tone === "danger") setAlertText(spoken);
    else setPoliteText(spoken);
  }, []);
  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* Plain live regions (no role) so they never collide with a page's own status or alert. */}
      <div className="sr-only" aria-live="polite" aria-atomic="true" data-toast-live="polite">{politeText}</div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true" data-toast-live="assertive">{alertText}</div>
      <ol
        ref={listRef}
        aria-label="Notifications"
        data-print="hide"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--layout-bottomnav-height)+1rem+env(safe-area-inset-bottom))] z-(--z-toast) flex flex-col items-center gap-2 px-4 lg:inset-x-auto lg:right-6 lg:bottom-6 lg:items-end data-[place=top]:top-[calc(var(--layout-topbar-height)+1rem)] data-[place=top]:bottom-auto"
      >
        {toasts.map((toast) => <Toast key={toast.id} toast={toast} onDismiss={() => {
          // Give keyboard focus back before the pressed button goes away.
          if (listRef.current?.contains(document.activeElement) && lastFocus.current?.isConnected) lastFocus.current.focus();
          dismiss(toast.id);
        }} />)}
      </ol>
    </ToastContext.Provider>
  );
}

function Toast({ toast, onDismiss }: { toast: ToastItem; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);
  const Icon = ICONS[toast.tone];
  useEffect(() => {
    if (toast.tone === "danger" || paused) return;
    const timer = window.setTimeout(onDismiss, DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [toast.tone, paused, onDismiss]);

  return (
    <li
      data-tone={toast.tone}
      className={cn(
        "pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-(--toast-radius) bg-(--toast-bg) py-3 pr-2 pl-4 text-sm text-(--toast-fg) shadow-(--modal-shadow)",
      )}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon width={20} height={20} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 py-0.5">{toast.message}</p>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
        className="-my-1 inline-flex size-(--target-touch) shrink-0 items-center justify-center rounded-(--radius-md) hover:bg-white/10"
      >
        <XIcon width={18} height={18} />
      </button>
    </li>
  );
}
