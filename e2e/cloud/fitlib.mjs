// Linux cloud container only. association_docs#252: what a browser check of the built app needs when there is no server: the
// app's own files with made-up answers, a signed-in session, the six windows of the spec (association_docs#232), and the
// measuring of a page against them. `page-frame.mjs` uses it for the pages on the page frame; #253 for every page.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as catalog from '../../src/app/core/permissions/permissions.ts';

/** The windows that must pass. */
export const SIZES = [
  { name: 'big desktop', width: 1920, height: 950 },
  { name: 'laptop', width: 1440, height: 780 },
  { name: 'small laptop', width: 1366, height: 640 },
  { name: 'tablet, lying', width: 1024, height: 768 },
  { name: 'tablet, standing', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
];
/** Up to this width the bottom bar shows and the main button is fixed above it. */
export const NARROW = 900;

export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = id(1);
const leaves = (o) => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(leaves) : []);
/** Every permission of the app's own catalog. */
export const ALL_PERMISSIONS = [...new Set(Object.entries(catalog).filter(([k]) => k.endsWith('Permissions')).flatMap(([, v]) => leaves(v)))];

function session(permissions) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const until = new Date(exp * 1000).toISOString();
  const token = `${part({ alg: 'none' })}.${part({ sub: ME, email: 'x', name: 'موظف التجربة', roles: ['Admin'], permissions, exp })}.x`;
  return { accessToken: token, accessTokenExpiresAt: until, sessionExpiresAt: until, mustChangePassword: false, employeeId: ME };
}

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
export const BUILD = fileURLToPath(new URL('../../dist/association_web/browser', import.meta.url));

/** What every page reads, whatever it shows: the pins of the signed-in person. */
const COMMON = { '/api/employees/me/preferences': { menuPins: [], createPins: [], reportPins: [] } };

/**
 * Serves the build in `root`. `answers(path, query)` gives the body of an API read, `{ rows, total }` for a list whose count is in
 * a header, or undefined for `[]`. `FIT_CALLS=1` prints the reads nobody answered.
 */
export async function serve(answers, { root = BUILD, permissions = ALL_PERMISSIONS } = {}) {
  const dir = resolve(root);
  if (!existsSync(join(dir, 'index.html'))) throw new Error(`no build in ${dir}: run npm run build first`);
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith('/api/')) {
      res.setHeader('content-type', 'application/json');
      if (path === '/api/auth/refresh') return res.end(JSON.stringify(session(permissions)));
      const body = COMMON[path] ?? answers(path, url.searchParams);
      if (body === undefined && process.env.FIT_CALLS) console.log(`  unanswered: ${path}`);
      if (body?.rows) res.setHeader('X-Total-Count', String(body.total));
      return res.end(JSON.stringify(body?.rows ?? body ?? []));
    }
    let file = join(dir, path);
    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
    return createReadStream(file).pipe(res);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

/**
 * Opens a page in a window of `size` and waits for its own content (`ready`, a selector), its fonts and its reads. `zoom: 2` is
 * the browser's own text at 200 %: half the window, each point twice as big. `before` runs in the page before the app does.
 */
export async function openAt(browser, base, path, size, { ready = '#main h1', zoom = 1, before } = {}) {
  const context = await browser.newContext({
    viewport: { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) },
    deviceScaleFactor: zoom,
    locale: 'ar-EG',
    hasTouch: size.width <= NARROW,
  });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message.split('\n')[0]));
  if (before) await page.addInitScript(before);
  await page.goto(`${base}${path}`);
  await page.locator(ready).first().waitFor({ timeout: 20000 });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  return page;
}

/** Runs `one` on every job, as many at a time as the computer has cores. The jobs must not depend on each other. */
export async function sideBySide(jobs, one, lanes = Math.max(2, availableParallelism())) {
  const left = [...jobs];
  const lane = async () => {
    while (left.length) await one(left.shift());
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}

/** The layout stands still: the same boxes for five frames. */
export const settled = (page) =>
  page.evaluate(async () => {
    const shot = () =>
      [...document.querySelectorAll('#main *')]
        .slice(0, 400)
        .map((e) => e.getBoundingClientRect())
        .map((r) => [Math.trunc(r.top), Math.trunc(r.height)].join())
        .join(';');
    let last = shot();
    let same = 0;
    for (let i = 0; i < 200 && same < 5; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = shot();
      same = now === last ? same + 1 : 0;
      last = now;
    }
  });

/**
 * In the page: every way it breaks «the page fills the window and never scrolls», as `{ part, fault }`, and what was seen.
 * It looks at where things are and at what moves, not at how the page is made.
 */
function look() {
  const faults = [];
  const say = (part, fault) => faults.push({ part, fault });
  const main = document.querySelector('#main');
  const shown = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width > 1 && !e.closest('[role="dialog"]');
  const name = (e) => e.getAttribute('data-testid') || (e.className?.toString() ?? '').split(' ')[0] || e.tagName.toLowerCase();
  const px = (n) => `${Math.round(n * 10) / 10}px`;
  const bar = document.querySelector('.app-shell__modbar');
  const barTop = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight;
  const top = document.querySelector('.app-topbar')?.getBoundingClientRect().bottom ?? 0;
  const seen = { barTop, top };

  // 1. The document and the shell are the window, and do not move when pushed.
  const root = document.scrollingElement;
  if (root.scrollHeight > innerHeight) say('the page', `is ${px(root.scrollHeight)} tall in a window of ${px(innerHeight)}`);
  if (root.scrollWidth > innerWidth) say('the page', `is ${px(root.scrollWidth)} wide in a window of ${px(innerWidth)}`);
  for (const e of [root, document.body, document.querySelector('.app-shell'), document.querySelector('.app-shell__main'), main]) {
    const was = [e.scrollTop, e.scrollLeft];
    e.scrollTop += 400;
    e.scrollLeft -= 400;
    const part = e === root ? 'the page' : `the shell (${name(e)})`;
    if (e.scrollTop !== was[0]) say(part, `scrolls down by ${px(e.scrollTop - was[0])}`);
    if (e.scrollLeft !== was[1]) say(part, `scrolls sideways by ${px(was[1] - e.scrollLeft)}`);
    [e.scrollTop, e.scrollLeft] = was;
  }
  const shell = document.querySelector('.app-shell').getBoundingClientRect();
  if (Math.abs(shell.height - innerHeight) > 0.5) say('the shell', `is ${px(shell.height)} tall in a window of ${px(innerHeight)}`);
  if (Math.abs(shell.width - innerWidth) > 0.5) say('the shell', `is ${px(shell.width)} wide in a window of ${px(innerWidth)}`);

  // 2. One scrolling area: none inside another that moves the same way.
  const scrolls = (e, axis) => ['auto', 'scroll'].includes(getComputedStyle(e)[axis]);
  const moves = (e) => scrolls(e, 'overflowY') && e.scrollHeight > e.clientHeight + 1 && e.tagName !== 'TEXTAREA';
  const scrollers = [...main.querySelectorAll('*')].filter((e) => shown(e) && moves(e));
  for (const e of scrollers) {
    for (let up = e.parentElement; up; up = up.parentElement) {
      if (up !== root && up !== document.body && moves(up)) say(name(e), `scrolls inside ${name(up)}, which scrolls too`);
    }
  }
  seen.scrollers = scrollers.map(name);

  // 3. The title, the main button and the pager are in the window, at the start of the content and at its end.
  const all = (s) => [...main.querySelectorAll(s)].filter(shown);
  const parts = { title: all('h1')[0], 'main button': all('.ams-btn--primary')[0], pager: all('nav.ams-pager')[0] };
  seen.parts = Object.keys(parts).filter((k) => parts[k]);
  if (!parts.title) say('title', 'is not on the page');
  const inside = (when) => {
    for (const [part, e] of Object.entries(parts)) {
      if (!e) continue;
      const r = e.getBoundingClientRect();
      if (r.top < top - 0.5 || r.bottom > barTop + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5) {
        say(part, `is outside the window ${when}: ${px(r.top)} to ${px(r.bottom)}, the window is ${px(top)} to ${px(barTop)}`);
      }
    }
  };
  const toEnd = () => {
    root.scrollTop = root.scrollHeight;
    for (const e of scrollers) e.scrollTop = e.scrollHeight;
  };
  const toStart = () => {
    root.scrollTop = 0;
    for (const e of scrollers) e.scrollTop = 0;
  };
  inside('at the start');
  toEnd();
  inside('at the end of the content');

  // 4. At the end of the content its last row is clear of the main button and of the bottom bar.
  const rows = all('li, tbody tr, .ams-card, .ams-fgroup').filter((e) => !e.closest('nav, header'));
  const last = rows.reduce((a, b) => (a && a.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom ? a : b), null);
  if (last) {
    const r = last.getBoundingClientRect();
    let fixed = parts['main button'];
    while (fixed && fixed !== main && getComputedStyle(fixed).position !== 'fixed') fixed = fixed.parentElement;
    const end = fixed && fixed !== main ? fixed.getBoundingClientRect() : null;
    seen.mainIsFixed = !!end;
    if (end && r.bottom > end.top + 0.5) say('main button', `covers the last row (${name(last)}): it starts at ${px(end.top)}, the row ends at ${px(r.bottom)}`);
    if (end && Math.abs(end.bottom - barTop) > 1.5) say('main button', `is not on the bottom bar: it ends at ${px(end.bottom)}, the bar starts at ${px(barTop)}`);
    if (r.bottom > barTop + 0.5) say(name(last), `the last row ends at ${px(r.bottom)}, under the window's end at ${px(barTop)}`);
  }
  toStart();

  // 5. Nothing is cut: what does not scroll is inside the window.
  const held = (e) => {
    for (let up = e.parentElement; up && up !== main; up = up.parentElement) if (scrolls(up, 'overflowY') || scrolls(up, 'overflowX')) return true;
    return false;
  };
  const cut = all(':is(button, a, input, select, h1, h2, h3, p, td, th)').find((e) => {
    const r = e.getBoundingClientRect();
    return r.height > 1 && (r.bottom > barTop + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5) && !held(e);
  });
  if (cut) say(name(cut), `«${cut.textContent.trim().slice(0, 30)}» is cut: nothing scrolls to it`);
  return { faults, seen };
}
export const measure = (page) => page.evaluate(look);

/** In the page: what cannot be brought into sight and pressed, of everything a person can use. For text at 200 %. */
function unreachable() {
  const usable = 'a, button, input, select, textarea, [role="tab"]';
  const all = [...document.querySelector('#main').querySelectorAll(usable)].filter(
    (e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[role="dialog"]') && e.getBoundingClientRect().width > 1,
  );
  const out = [];
  for (const e of all) {
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = e.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    // A script can scroll what a person cannot: an area whose overflow is hidden.
    let byScript = false;
    for (let up = e.parentElement; up; up = up.parentElement) {
      if (getComputedStyle(up).overflowY !== 'hidden' || !up.scrollTop) continue;
      byScript = true;
      up.scrollTop = 0;
    }
    if (!byScript && at && (e.contains(at) || e.labels?.[0]?.contains(at))) continue;
    out.push(`«${(e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().slice(0, 30)}»`);
  }
  return { out, count: all.length };
}
export const reach = (page) => page.evaluate(unreachable);
