/**
 * Where focus goes when a dialog closes: back to the button that opened it, or to the list heading.
 * A button can also disappear a moment later, when the list reloads (the "first Wallet" button does).
 * Focus then moves to the heading, so a keyboard or screen reader Customer never starts again at the top.
 */
export function returnFocus(event: Event, opener: HTMLElement | null | undefined, headingId?: string) {
  const heading = () => (headingId ? document.getElementById(headingId) : null);
  const target = opener?.isConnected ? opener : heading();
  if (!target) return;
  event.preventDefault();
  target.focus();
  if (target !== opener || !headingId) return;
  let checks = 0;
  const timer = setInterval(() => {
    if (typeof document === "undefined" || ++checks > 50) return clearInterval(timer);
    if (opener.isConnected) return;
    clearInterval(timer);
    if (document.activeElement === document.body) heading()?.focus();
  }, 100);
}
