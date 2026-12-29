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

/** Runs in the page: opens every menu a person sees, one after the other, and closes it again. What it shows is inside the window, no part of the page cuts
 * it, and each of its lines is 40 high, 44 for a finger; one of two lines is higher. In a list the first row and the last one in sight are enough. */
export async function menus({ look, w }) {
  const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d.getBoundingClientRect().height > 0);
  const root = dialogs.at(-1) ?? document.body;
  const px = Math.round;
  const box = (e) => e.getBoundingClientRect();
  const shown = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box(e).height > 1;
  const things = () => [...document.body.querySelectorAll('button, a[href], input, [role="menuitem"], [role="option"], [role="checkbox"]')].filter(shown);
  // After the app has drawn what the press did.
  const frame = window.__rules?.frame ?? requestAnimationFrame.bind(window);
  const drawn = () => new Promise((done) => frame(() => frame(done)));
  const inSight = (e) => { const r = box(e); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!top && e.contains(top); };
  const moves = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1;

  /** What is wrong with one line of an open menu; when the menu scrolls itself its other lines wait in it, and its own box is looked at. */
  const wrong = (e, opener) => {
    const r = box(e);
    let cuts = null;
    for (let up = e.parentElement; up && up !== document.body; up = up.parentElement) {
      if (!up.contains(opener) && moves(up)) return wrong(up, opener);
      const s = getComputedStyle(up);
      const b = box(up);
      if (up.contains(opener) && /auto|scroll|hidden|clip/.test(s.overflowY + s.overflowX) && (r.top < b.top - 1 || r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1)) cuts ??= up;
      if (s.position === 'fixed') break;
    }
    if (r.top < -0.5 || r.bottom > innerHeight + 0.5) return `opens outside the window: ${px(r.top)} to ${px(r.bottom)} in ${innerHeight}px`;
    if (r.left < -0.5 || r.right > innerWidth + 0.5) return `opens past the side of the window: ${px(r.left)} to ${px(r.right)} in ${innerWidth}px`;
    if (cuts) return `opens where ${cuts.localName}.${cuts.classList[0] ?? ''} cuts it: ${px(r.top)} to ${px(r.bottom)} in ${px(box(cuts).top)} to ${px(box(cuts).bottom)}`;
    if (e.closest('ams-button, ams-pin-button')) return null; // a button in it, not one of its lines
    if (!inSight(e)) return `is covered where it opens: ${px(r.top)} to ${px(r.bottom)}`;
    const least = w.touch ? 44 : e.localName === 'input' ? 38 : 40;
    return r.height < least - 0.5 ? `a line of a menu ${Math.round(r.height * 10) / 10}px high, not ${least}` : null;
  };

  const lists = new Map();
  for (const e of root.querySelectorAll('[aria-haspopup="true"], [aria-haspopup="menu"]')) {
    if (!shown(e) || e.disabled) continue;
    const list = e.closest('tr, .ams-table-card, li')?.parentElement ?? e;
    lists.set(list, [...(lists.get(list) ?? []), e]);
  }
  const out = [];
  for (const all of lists.values()) {
    const seen = all.filter(inSight);
    if (!seen.length) { all[0].scrollIntoView({ block: 'nearest' }); seen.push(all[0]); }
    for (const opener of new Set([seen[0], seen.at(-1)])) {
      const before = new Set(things());
      const at = location.href;
      opener.click();
      await drawn();
      const items = things().filter((e) => !before.has(e));
      const bad = items.map((e) => ({ e, says: wrong(e, opener) })).find((x) => x.says);
      if (bad) out.push(look(root).fault('menus', bad.e, bad.says));
      if (items.length && location.href === at) { opener.click(); await drawn(); }
    }
  }
  return out;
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
