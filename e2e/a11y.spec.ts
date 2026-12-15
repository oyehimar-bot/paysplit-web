// WCAG 2.2 AA checks that a browser can make: axe (contrast, names, target size), reflow, visible and unobscured focus.
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { answer, expect, newCustomer, settled, test } from "./fixtures";

const WIDTHS = [320, 390, 768, 1024, 1440];
const PUBLIC = ["/", "/login", "/signup", "/forgot-password"];
const PRIVATE = [
  "/dashboard", "/transactions", "/transactions/t1", "/transactions/t4", "/destination", "/wallets/w-rent", "/beneficiaries/b-mum",
  "/split-rules", "/split-rules/runs/run-1", "/notifications", "/settings", "/kyc", "/setup/income",
];

async function checkPage(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const found = violations.flatMap((item) => item.nodes.map((node) => `${where}: ${item.id}: ${node.target.join(" ")}: ${node.any[0]?.message ?? item.help}`));
  // 1.4.10 Reflow: no sideways scrolling.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (wide > 0) found.push(`${where}: ${wide}px wider than the screen`);
  // Hidden overflow hides a cut-off control from the check above, so measure every control.
  found.push(...await page.evaluate((at) => [...document.querySelectorAll<HTMLElement>("a, button, input, select, textarea")].flatMap((el) => {
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || !el.checkVisibility()) return [];
    for (let parent = el.parentElement; parent; parent = parent.parentElement) if (/auto|scroll/.test(getComputedStyle(parent).overflowX)) return [];
    return box.right > window.innerWidth + 0.5 || box.left < -0.5 ? [`${at}: "${(el.getAttribute("aria-label") ?? el.textContent ?? el.tagName).trim().slice(0, 40)}" is cut off at the screen edge`] : [];
  }), where));
  return found;
}

/** Tab through the whole page. Returns every stop without a visible focus style (2.4.7) or fully covered by something else (2.4.11). */
async function walk(page: Page, where: string) {
  const problems: string[] = [];
  let stops = 0;
  for (; stops < 150; stops++) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      // Day, month and year of one date field are three stops: check it once, because focusing it again would jump back to the day.
      const seen = window as Window & { lastStop?: Element };
      if (seen.lastStop === el) return { name: "", ring: true, clear: true };
      seen.lastStop = el;
      const label = (el as HTMLInputElement).labels?.[0] ?? null;
      const box = el.getBoundingClientRect();
      const small = box.width <= 1 || box.height <= 1 || getComputedStyle(el).opacity === "0";
      const shown = small && label ? label : el;
      // A shadow or border that is always there is not a focus style: compare with and without focus.
      const look = () => [el, label, el.nextElementSibling, el.parentElement].map((node) => {
        if (!node) return "";
        const css = getComputedStyle(node);
        const outline = css.outlineStyle === "none" || parseFloat(css.outlineWidth) === 0 || /rgba\(0, 0, 0, 0\)|transparent/.test(css.outlineColor) ? "" : css.outline;
        return [css.boxShadow, outline].join("|");
      }).join("/");
      const still = document.createElement("style");
      still.textContent = "*, *::before, *::after { transition: none !important; }";
      document.head.append(still);
      const focused = look();
      const keep = (event: Event) => event.stopImmediatePropagation();
      for (const type of ["blur", "focus", "focusin", "focusout"]) window.addEventListener(type, keep, true);
      el.blur();
      const plain = look();
      el.focus({ preventScroll: true });
      for (const type of ["blur", "focus", "focusin", "focusout"]) window.removeEventListener(type, keep, true);
      still.remove();
      const rect = shown.getBoundingClientRect();
      const points = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [rect.left + rect.width * x, rect.top + rect.height * y]));
      const clear = points.some(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return Boolean(hit && (shown.contains(hit) || hit.contains(shown) || (label && label.contains(hit))));
      });
      return {
        name: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? label?.textContent ?? el.textContent ?? "").trim().slice(0, 40)}"`,
        ring: focused !== plain,
        clear,
      };
    });
    if (!stop) break;
    if (!stop.ring) problems.push(`${where}: no visible focus on ${stop.name}`);
    if (!stop.clear) problems.push(`${where}: focus is covered on ${stop.name}`);
  }
  if (stops === 0 || stops === 150) problems.push(`${where}: ${stops} Tab stops`);
  return problems;
}

for (const path of [...PUBLIC, ...PRIVATE]) {
  test(`axe, reflow and keyboard: ${path}`, async ({ page, api }) => {
    if (PRIVATE.includes(path)) await api.signIn();
    const problems: string[] = [];
    await page.goto(path);
    await settled(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 768 ? 700 : 900 });
      problems.push(...await checkPage(page, `${width}px`));
    }
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 700 : 800 });
      await page.goto(path);
      await settled(page);
      problems.push(...await walk(page, `${width}px`));
    }
    expect(problems).toEqual([]);
  });
}

test("axe, reflow and keyboard: the Beneficiaries view", async ({ page, api }) => {
  await api.signIn();
  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/destination");
    await settled(page);
    await page.getByRole("button", { name: "Beneficiaries", exact: true }).click();
    await settled(page);
    await expect(page.getByText("Ngozi Obi").first()).toBeVisible();
    problems.push(...await checkPage(page, `${width}px`));
  }
  problems.push(...await walk(page, "1440px"));
  expect(problems).toEqual([]);
});

test("axe, reflow and keyboard: a Split Rule with an unknown status", async ({ page, api }) => {
  await api.signIn();
  const { data } = api.routes["GET /split-rules"] as { data: object[] };
  api.routes["GET /split-rules"] = { data: data.map((rule, index) => (index === 1 ? { ...rule, status: undefined } : rule)) };
  const problems: string[] = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/split-rules");
    await settled(page);
    await expect(page.getByText("Status unknown")).toBeVisible();
    problems.push(...await checkPage(page, `${width}px`));
    if (width === 320 || width === 1440) await page.screenshot({ path: test.info().outputPath(`${width}.png`), fullPage: true });
  }
  problems.push(...await walk(page, "1440px"));
  expect(problems).toEqual([]);
});

test("axe and reflow on a new Customer's empty pages", async ({ page, api }) => {
  await api.signIn();
  api.routes = newCustomer();
  const problems: string[] = [];
  for (const path of ["/dashboard", "/transactions", "/destination", "/split-rules", "/notifications", "/kyc", "/setup/income"]) {
    await page.goto(path);
    await settled(page);
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      problems.push(...await checkPage(page, `${path} ${width}px`));
    }
  }
  expect(problems).toEqual([]);
});

test("dialogs: axe, reflow, focus trap, Escape and focus return", async ({ page, api }) => {
  test.slow();
  await api.signIn();
  const problems: string[] = [];
  const DIALOGS: [string, RegExp, string?][] = [
    ["/destination", /Create New Wallet|Create Wallet|New Wallet/],
    ["/destination", /^Edit Rent and bills/],
    ["/destination", /^Move money from Rent and bills/],
    ["/destination", /^Delete Rent and bills/],
    ["/destination", /Add (New )?Beneficiary/, "Beneficiaries"],
    ["/destination", /^Edit Ngozi Obi/, "Beneficiaries"],
    ["/destination", /^Delete Ngozi Obi/, "Beneficiaries"],
    ["/split-rules", /^Add Split Rule/],
    ["/split-rules", /^Delete Mum/],
    ["/split-rules", /Run Split Run now/],
  ];
  for (const [path, opener, view] of DIALOGS) {
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(path);
      await settled(page);
      if (view) await page.getByRole("button", { name: view, exact: true }).click();
      const button = page.getByRole("button", { name: opener }).first();
      await button.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("[aria-busy=true]")).toHaveCount(0);
      await page.evaluate(() => Promise.all(document.getAnimations().map((item) => item.finished.catch(() => undefined))));
      problems.push(...await checkPage(page, `${path} ${opener} ${width}px`));
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press("Tab");
        if (!(await page.evaluate(() => Boolean(document.activeElement?.closest("[role=dialog]"))))) problems.push(`${path} ${opener}: Tab left the dialog`);
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();
    }
  }
  expect(problems).toEqual([]);
});

test("a toast never covers the focused control (2.4.11)", async ({ page, api }) => {
  await api.signIn();
  api.routes["PATCH /split-rules/r-rent"] = () => answer(200, { id: "r-rent", name: "Rent", priority: 1, destinationType: "wallet", walletId: "w-rent", method: "fixed", value: 30_000_000, status: "paused" });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/split-rules");
    await settled(page);
    const control = page.getByRole("button", { name: "Pause Rent" });
    // Put the button where toasts appear.
    await control.evaluate((el, gap) => window.scrollBy(0, el.getBoundingClientRect().bottom - (window.innerHeight - gap)), width === 390 ? 100 : 30);
    await control.focus();
    await page.keyboard.press("Enter");
    const list = page.getByRole("list", { name: "Notifications", exact: true });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(control).toBeEnabled();
    await control.focus();
    const overlap = await page.evaluate(() => {
      const a = document.activeElement!.getBoundingClientRect();
      const b = document.querySelector("ol[aria-label=Notifications]")!.getBoundingClientRect();
      return { onControl: document.activeElement !== document.body, hit: a.top < b.bottom && a.bottom > b.top && a.left < b.right && a.right > b.left };
    });
    expect(overlap).toEqual({ onControl: true, hit: false });
  }
});
