// Opens the pages, in every state and at every size, and gives back what they break.
import { mkdirSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import * as catalog from '../../../src/app/core/permissions/permissions.ts';
import { context, go, newPage, open, resize, settle, thrown } from './browser.mjs';
import { WORDS } from './ink.mjs';
import { letterReader } from './letters.mjs';
import { inPage } from './measure.mjs';
import * as frame from './scrolling.mjs';
import { everyPermission, READER, readerOf, serve, STATES } from './server.mjs';
import { narrow, openWindows } from './windows.mjs';

/** Screen, and the window its browser leaves. The widest first: a page is loaded once and then made smaller. */
export const SIZES = [
  { width: 1920, height: 950 }, { width: 1440, height: 780 }, { width: 1366, height: 640 },
  { width: 1024, height: 768, finger: true }, { width: 768, height: 1024, finger: true }, { width: 390, height: 844, finger: true },
];
export const sizeName = (s) => `${s.width}×${s.height}`;
/** Where the windows are opened, and what they are then made: the laptop, the standing tablet and the phone. */
const WINDOW_SIZES = [SIZES[1], SIZES[4], SIZES[5]];
/** What a reader sees differs only in its buttons: a laptop and a phone show it. */
const READER_SIZES = [SIZES[1], SIZES[5]];
const MOST_PICTURES = 40;

/** The window as the rules see it: `touch` up to 900px, and what this page may do. */
export const windowOf = (page, size) => ({
  ...size, touch: size.width <= 900, words: WORDS,
  page: page.id.split('.')[0], record: !!page.record, mayScroll: !!page.mayScroll, skip: [...(page.skip ?? []), ...(page.mayScroll ? ['scrolling'] : [])],
});

/** Everything the rules say about the page as it stands. */
export async function measure(page, w, readLetters) {
  const found = await page.evaluate((x) => window.__measure(x), w);
  const letters = await readLetters(page, found.letters, w);
  return [...letters, ...found.faults, ...(w.menus ? await page.evaluate((x) => window.__menus(x), w) : [])];
}

/** The states a page is opened in: every one, and as a reader, unless it names its own. */
export const statesOf = (p) => (p.signedIn === false ? ['signed-out'] : (p.states ?? [...STATES, READER]));
/** With too much data the windows and tabs of a page are opened too. */
export const opensWindows = (p) => p.signedIn !== false && !p.press && !p.mayScroll && !p.becomes && !p.section;

/** `{ faults, broken, unknown, opened, windows }`. `broken`: what the made-up answers did to a page, a fault of this check and not of the
 * page. `picture(fault)` says whether a fault is worth a picture. */
export async function run({ browser, root, shapes, pages, out, picture = () => false }) {
  const permissions = everyPermission(catalog);
  const app = { root: join(root, 'dist/association_web/browser'), shapes, permissions };
  const script = inPage(frame.READY ? { scrolling: frame.scrolling } : {});
  const isIn = (p, state) => statesOf(p).includes(state);
  const [servers, contexts] = [{}, {}];
  for (const state of [...STATES, READER, 'signed-out']) {
    if (!pages.some((p) => isIn(p, state))) continue;
    servers[state] = await serve({ ...app, state, permissions: state === READER ? readerOf(permissions) : permissions, signedIn: state !== 'signed-out' });
    contexts[state] = await context(browser, { hold: state === 'loading', known: ['loading', 'failed'].includes(state) });
    await contexts[state].addInitScript(script);
  }
  const jobs = Object.keys(servers).flatMap((state) => pages.filter((p) => isIn(p, state)).map((p) => ({ state, p })))
    .sort((a, b) => Number(!!b.p.mayScroll && !b.p.press) - Number(!!a.p.mayScroll && !a.p.press)); // the catalogue takes the longest: the others are done beside it
  const readLetters = letterReader();
  const faults = new Map();
  const broken = new Set();
  const windows = [];
  const took = [];
  let pictures = 0;
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const note = async (page, p, state, size, found) => {
    for (const f of found) {
      const key = [p.id, f.rule, f.part, size.width].join('|');
      const kept = faults.get(key);
      if (kept) { kept.times++; if (!kept.states.includes(state)) kept.states.push(state); continue; }
      const { box, ...rest } = f;
      const fault = { page: p.id, size: size.width, window: sizeName(size), states: [state], times: 1, ...rest };
      faults.set(key, fault);
      if (picture(fault) && pictures < MOST_PICTURES) {
        pictures++;
        fault.picture = join(out, `${p.id}-${size.width}-${f.rule}-${pictures}.png`);
        await photograph(page, box, size, fault.picture);
      }
    }
  };

  /** One page in one state, at every size. `running`: the app is open in `page` already. True when its windows were opened: what they left behind (a
   * message, a narrow window) must not stand on the next page. */
  const visit = async (page, running, { state, p }) => {
    await resize(page, SIZES[0]);
    let rested = running ? await go(page, p.path) : await open(page, servers[state].url + p.path);
    const at = new URL(page.url());
    if (state === READER && at.pathname === '/not-authorized') return;
    if (at.pathname + at.search !== (p.becomes ?? p.path)) broken.add(`${p.id} (${state}): ${p.path} opened ${at.pathname}${at.search}`);
    for (const press of [p.press ?? []].flat()) {
      await page.locator(press).first().click({ timeout: 5000 });
      rested = (await settle(page)) && rested;
    }
    for (const size of state === READER ? READER_SIZES : SIZES) {
      if (size !== SIZES[0]) {
        await resize(page, size);
        rested = (await settle(page, { calm: 3 })) && rested;
      }
      if (p.narrow && size.width > 560) rested = (await narrow(page)) && rested;
      await note(page, p, state, size, await measure(page, { ...windowOf(p, size), menus: !['loading', 'failed', READER].includes(state) }, readLetters));
    }
    const opens = state === 'much' && opensWindows(p);
    if (opens) {
      const names = await openWindows(page, p, servers[state].url, WINDOW_SIZES, async (name, size) => {
        const on = { ...p, id: `${p.id}.${name}` };
        await note(page, on, state, size, await measure(page, { ...windowOf(on, size), menus: true }, readLetters));
      });
      windows.push(...names.map((name) => `${p.id}.${name}`));
    }
    if (!rested) broken.add(`${p.id} (${state}): the page never came to rest`);
    for (const said of await thrown(page)) broken.add(`${p.id} (${state}): the page ${said}`);
    return opens;
  };

  const work = async () => {
    let kept = null;
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { state, p } = job;
      const alone = !!p.press || p.signedIn === false;
      if (kept && (alone || kept.state !== state)) { await kept.page.close(); kept = null; }
      const page = kept?.page ?? (await newPage(contexts[state]));
      const began = Date.now();
      try {
        const used = await visit(page, !!kept, job);
        kept = alone || used ? null : { page, state };
      } catch (e) {
        broken.add(`${p.id} (${state}): ${e.message.split('\n')[0]}`);
        kept = null;
      }
      if (!kept) await page.close();
      took.push({ page: p.id, state, ms: Date.now() - began });
    }
    await kept?.page.close();
  };
  try {
    await Promise.all(Array.from({ length: Math.min(12, availableParallelism() * 2) }, work));
  } finally {
    await Promise.all(Object.values(contexts).map((c) => c.close()));
    Object.values(servers).forEach((s) => s.close());
  }
  return { faults: [...faults.values()], broken: [...broken], unknown: [...new Set(Object.values(servers).flatMap((s) => [...s.unknown]))], opened: new Set(pages.map((p) => p.id)), windows, slowest: took.sort((a, b) => b.ms - a.ms).slice(0, 25) };
}

/** A picture of the part with a red frame around it, and the page around that. */
async function photograph(page, box, size, path) {
  await page.evaluate((b) => {
    const mark = Object.assign(document.createElement('div'), { id: '__mark' });
    mark.style.cssText = `position:absolute;z-index:2147483647;pointer-events:none;outline:3px solid red;outline-offset:2px;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
    document.documentElement.append(mark);
  }, box);
  const top = Math.max(0, box.y - 200);
  await page.screenshot({ path, fullPage: true, clip: { x: 0, y: top, width: size.width, height: Math.min(700, box.h + 400) }, timeout: 10_000 });
  await page.evaluate(() => document.getElementById('__mark')?.remove());
}
