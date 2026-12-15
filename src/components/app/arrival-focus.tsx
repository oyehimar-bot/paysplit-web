"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const CHECK_MS = 50;
const GIVE_UP_AFTER_MS = 10_000;

/**
 * After a page change that removed the focused control (login, logout, a "Continue" link, a delete),
 * focus the new page's main heading. A control that is still there, such as a navigation link, keeps its focus.
 */
export function ArrivalFocus() {
  const pathname = usePathname();
  const previous = useRef(pathname);

  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    let waited = 0;
    const timer = setInterval(() => {
      waited += CHECK_MS;
      const focused = document.activeElement;
      const heading = document.querySelector<HTMLElement>("h1");
      if (waited > GIVE_UP_AFTER_MS || (focused && focused !== document.body)) return clearInterval(timer);
      if (!heading) return;
      clearInterval(timer);
      if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      heading.focus();
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [pathname]);

  return null;
}
