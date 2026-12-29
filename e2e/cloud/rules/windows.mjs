// The windows of the pages, each opened as a person opens it. There is no list to keep: on every page that has moved the check presses the
// main button, «تصفية» and the first row, and on the page of one record the main button and every tab. In a window it presses every tab, and the main
// button of a form with nothing in it, which is then refused. A press that opens nothing (it leads to another page) is no window.
import { go, open, resize, settle } from './browser.mjs';

/** Runs in the page: finds what to press as a person sees it, presses it, and says whether it was there. `what`: `main`, `filters`, `row`, or the
 * number of a tab. */
export function press({ look, what }) {
  const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d.getBoundingClientRect().height > 0);
  const root = dialogs.at(-1) ?? document.querySelector('main') ?? document.body;
  const l = look(root);
  const tabs = () => [...(root.querySelector('[role="tablist"]')?.querySelectorAll('[role="tab"]') ?? [])];
  const found = {
    main: () => l.mains(root)[0]?.el,
    filters: () => l.controls.find((c) => c.kind === 'button' && /^تصفية( \d+)?$/.test(c.name))?.el,
    // The row itself, and not a link or a button in it.
    row: () => root.querySelector('tbody tr[tabindex="0"], .ams-table-cards > [tabindex="0"], .ams-rows tbody tr, .ams-row-cards button'),
  }[what] ?? (() => tabs()[what]);
  const el = found();
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
  el.click();
  return true;
}

/** `see(name, size, narrow)` measures what is on the screen. `sizes`: the first one is where the presses are made. Gives back the names of what
 * was opened. */
export async function openWindows(page, p, base, sizes, see) {
  const names = [];
  const does = (what) => page.evaluate((w) => window.__press(w), what);
  const shown = () => page.evaluate(() => [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d.getBoundingClientRect().height > 0).length);
  const back = async () => {
    await resize(page, sizes[0]);
    await go(page, '/not-authorized');
    await go(page, p.path);
    // A window that asks before it closes, or a page that remembers one, starts again.
    if ((await shown()) || new URL(page.url()).pathname !== new URL(base + p.path).pathname) await open(page, base + p.path);
  };
  const look = async (name) => {
    names.push(name);
    await usual(page); // another page may have left its window of the same kind narrow
    for (const size of sizes) {
      if (size !== sizes[0]) {
        await resize(page, size);
        await settle(page, { calm: 3 });
      }
      await see(name, size, false);
      if (size === sizes[0] && (await narrow(page))) {
        await see(`${name}-narrow`, size, true);
        await usual(page);
      }
    }
    await resize(page, sizes[0]);
    await settle(page, { calm: 3 });
  };
  const tabsOf = async (name, inWindow) => {
    for (let i = 1; i < 8 && (await does(i)); i++) {
      await settle(page);
      if (inWindow && !(await shown())) return;
      await look(`${name}tab${i + 1}`);
    }
  };

  await resize(page, sizes[0]);
  if (p.record) {
    await back();
    await tabsOf('', false);
  }
  for (const what of p.record ? ['main'] : ['main', 'filters', 'row']) {
    await back();
    if (!(await does(what))) continue;
    await settle(page);
    if (!(await shown())) continue;
    await look(what);
    if (what === 'main' && (await does('main'))) {
      await settle(page);
      if ((await shown()) && (await page.locator('[role="dialog"] [aria-invalid="true"], [role="dialog"] [role="alert"]').count())) await look('main-refused');
    } else if (what === 'row') {
      await tabsOf('row-', true);
    }
  }
  return names;
}

const edgeOf = (page) => page.locator('[role="dialog"] [role="separator"][aria-orientation="vertical"]').last();

/** The open side window as wide as it is at first: a double press on its edge. */
async function usual(page) {
  const edge = edgeOf(page);
  if (!(await edge.count())) return;
  await edge.dispatchEvent('dblclick');
  await settle(page, { calm: 3 });
}

/** Makes the open side window as narrow as a person can: its edge takes the keys. False when it has none (it is in the middle, or full). */
export async function narrow(page) {
  const edge = edgeOf(page);
  if (!(await edge.count())) return false;
  for (const key of ['Home', 'ArrowLeft', 'ArrowLeft']) await edge.press(key);
  await settle(page, { calm: 3 });
  return true;
}
