// The browser of the check, and one page of the app opened in it and waited for.
import { createRequire } from 'node:module';
import { guid, NOW } from './answers.mjs';

// What a computer has must not change what is measured. A CI machine has no mouse, so a part that asks `(hover: none)` grew there;
// and each system hints letters its own way, which moved them half a pixel. The check always has a mouse and no hinting.
const SAME_EVERYWHERE = ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--font-render-hinting=none'];

/** Playwright from `e2e/cloud/node_modules`, or the one the computer has. */
export async function launch() {
  let chromium;
  try {
    ({ chromium } = createRequire(import.meta.url)('playwright'));
  } catch {
    throw new Error('Playwright is not installed: npm ci --prefix e2e/cloud, then npx --prefix e2e/cloud playwright install chromium');
  }
  // A computer whose Chromium is not the one this Playwright pins names it here instead of downloading another.
  return chromium.launch({ headless: true, executablePath: process.env.AMS_CHROMIUM_PATH || undefined, args: SAME_EVERYWHERE });
}

/** In the page, before the app starts: counts the reads in flight and what the page changed last, and stops the movement.
 * `hold` keeps every answer back for ever, but the sign-in's: the page stays as it looks while it loads. It is done here and
 * not in the server, where six waiting reads would keep the app's own files waiting too. */
function watch(hold) {
  const w = (window.__rules = { busy: 0, last: performance.now(), thrown: [] });
  // A refused read is told to the console too; it is part of the `failed` state and no fault.
  const fault = (e) => {
    const real = e?.rejection ?? e?.reason ?? e;
    if (real instanceof Error && real.name !== 'HttpErrorResponse') w.thrown.push(`${real.name}: ${real.message.split('\n')[0]}`);
  };
  addEventListener('error', (e) => fault(e.error));
  addEventListener('unhandledrejection', (e) => fault(e.reason));
  const { error } = console;
  console.error = (...a) => { a.forEach(fault); error(...a); };
  // Counted until the body is in, not only the headers.
  const count = async (work) => {
    w.busy++;
    const done = () => { w.busy--; w.last = performance.now(); };
    try {
      const answer = await work;
      answer.clone().arrayBuffer().then(done, done);
      return answer;
    } catch (e) {
      done();
      throw e;
    }
  };
  const { fetch } = window;
  window.fetch = (...a) => {
    const { pathname } = new URL(a[0]?.url ?? a[0], location.href);
    return hold && pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/') ? new Promise(() => {}) : count(fetch(...a));
  };
  // A list that waits for its filters to rest reads after a short timer: until that has run once, the page is not ready.
  const waiting = new Set();
  const ended = (id) => waiting.delete(id) && (w.last = performance.now());
  const timed = (set, clear) => {
    const [start, stop] = [window[set].bind(window), window[clear].bind(window)];
    window[set] = (work, ms = 0, ...a) => {
      if (typeof work !== 'function' || ms > 400) return start(work, ms, ...a);
      const id = start((...b) => { ended(id); return work(...b); }, ms, ...a);
      waiting.add(id);
      return id;
    };
    window[clear] = (id) => { ended(id); stop(id); };
  };
  w.wait = setTimeout.bind(window);
  w.frame = requestAnimationFrame.bind(window);
  w.waiting = waiting;
  timed('setTimeout', 'clearTimeout');
  timed('setInterval', 'clearInterval');
  // And one that counts the rows that fit does it in the next frame.
  const drop = cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (work) => {
    const id = w.frame((t) => { ended(`f${id}`); work(t); });
    waiting.add(`f${id}`);
    return id;
  };
  window.cancelAnimationFrame = (id) => { ended(`f${id}`); drop(id); };
  new MutationObserver(() => (w.last = performance.now())).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  document.addEventListener('DOMContentLoaded', () => {
    const still = document.createElement('style');
    still.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
    document.head.append(still);
  });
}

/** In the page: after a frame is drawn (a new size is told to the page's parts then), resolves when nothing was read or changed for `calm` looks in a row, or
 * after `most` looks. Looks and not time: a busy computer gives few of them, so it can neither pass for a calm page nor use up the time of one that is
 * still being built. `last`: the time after which nobody waits any more. */
function settled({ calm, most, last }) {
  const w = window.__rules;
  const began = performance.now();
  let looks = 0;
  return new Promise((done) => {
    let [seen, turns] = [w.last, 0];
    const look = () => {
      const still = w.busy === 0 && w.waiting.size === 0 && w.last === seen && document.querySelector('app-root')?.childElementCount;
      turns = still ? turns + 1 : 0;
      seen = w.last;
      if (turns >= calm) done(true);
      else if (++looks > most || performance.now() - began > last) done(false);
      else w.wait(look, 8);
    };
    // A page that draws no frames must not hold the check: then the time alone decides.
    let started = false;
    const start = () => { if (!started) { started = true; look(); } };
    w.frame(() => w.frame(start));
    w.wait(start, 500);
  });
}

/** The app's own files on their way to each page: a page's code is loaded when it is first opened. */
const files = new WeakMap();

export async function newPage(context) {
  const page = await context.newPage();
  const way = { open: new Set(), came: 0, cdp: await context.newCDPSession(page) };
  files.set(page, way);
  const came = (r) => way.open.delete(r) && way.came++;
  page.on('request', (r) => !new URL(r.url()).pathname.startsWith('/api/') && way.open.add(r));
  page.on('requestfinished', came);
  page.on('requestfailed', came);
  return page;
}

/** `known`: the person was here before and had the bell (`PinStore` keeps it), so it is there also while no read is answered. */
export async function context(browser, { hold = false, known = false } = {}) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 780 }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', reducedMotion: 'reduce' });
  await c.addInitScript(watch, hold);
  await c.addInitScript((now) => {
    const Real = Date;
    const shift = Real.parse(now) - Real.now();
    window.Date = class extends Real {
      constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
      static now() { return Real.now() + shift; }
    };
  }, NOW);
  if (known) await c.addInitScript((who) => localStorage.setItem(`ams.bell.${who}`, 'true'), guid('employee', 0));
  return c;
}

/** The window of one screen. On a tablet and a phone there is a finger and no mouse: some parts take their full size only then. */
export async function resize(page, { width, height, finger = false }) {
  await files.get(page).cdp.send('Emulation.setTouchEmulationEnabled', { enabled: finger });
  await page.setViewportSize({ width, height });
}

/** Opens `path` and waits for it. */
export async function open(page, url) {
  await page.goto(url, { waitUntil: 'commit' });
  return settle(page);
}

/** Goes to another page of the app that is already open, as its own links do: the app is not started again. */
export async function go(page, path) {
  await page.evaluate((to) => {
    window.__rules.last = performance.now();
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, path);
  return settle(page);
}

/** Waits until the page has everything and rests. False when it never did: after 800 looks (about 8 seconds of a quiet computer), or a minute. */
export async function settle(page, { calm = 5, most = 800 } = {}) {
  const end = Date.now() + 60_000;
  const way = files.get(page);
  while (Date.now() < end) {
    const before = way.came;
    if (!(await page.evaluate(settled, { calm, most, last: Math.max(1, end - Date.now()) }))) return false;
    if (!way.open.size && way.came === before) return true;
  }
  return false;
}

/** What went wrong on the page since the last look, and what it shows that nobody wrote: both come from a made-up answer of the
 * wrong shape, not from a design rule. */
export const thrown = (page) =>
  page.evaluate(() => {
    const odd = document.body.innerText.match(/.{0,30}(\bNaN\b|\bundefined\b|\[object ).{0,20}/)?.[0];
    return [...window.__rules.thrown.splice(0).map((t) => `threw ${t}`), ...(odd ? [`shows «${odd.trim()}»`] : [])];
  });
