"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

const HideAmounts = createContext({ hidden: false, toggle: () => {} });

/** One switch for every amount inside it, for when someone else can see the screen. Outside it, amounts always show. */
export function HideAmountsProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  const value = useMemo(() => ({ hidden, toggle: () => setHidden((now) => !now) }), [hidden]);
  return <HideAmounts.Provider value={value}>{children}</HideAmounts.Provider>;
}

export const useHideAmounts = () => useContext(HideAmounts);

/** Wrap an amount in this so the switch covers it. */
export function Money({ children }: { children: ReactNode }) {
  const { hidden } = useHideAmounts();
  if (!hidden) return <>{children}</>;
  return (
    <>
      <span aria-hidden="true">••••••</span>
      <span className="sr-only">Amount hidden</span>
    </>
  );
}
