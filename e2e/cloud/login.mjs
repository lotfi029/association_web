// Linux cloud container only. Live-proof helpers for the web chain (docs/WEB-CHAIN-PLAN.md, W0 → W13).
//
// - Logs in through the real `/login` screen as `kproof.<role>@local` with AMS_TEST_PASSWORD.
// - The password lives only in this process's memory: it is typed into the page and never printed,
//   written to a file, or saved as storage state (no `storageState()` call anywhere, a fresh
//   in-memory context per role).
// - `/api/auth/*` allows 10 requests/min per IP. A 429 on the login waits for `Retry-After`
//   (61 s when the header is missing) and submits again.
// - Every `/api/` response of a session is recorded ({ method, path, status }) so a proof can
//   assert "no 403"; `visibleGuids(page)` is the no-GUID check of the page's visible text.

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_URL = process.env.AMS_WEB_URL ?? 'http://localhost:4200';
const HERE = dirname(fileURLToPath(import.meta.url));

/** The 8 roles of the chain (+ the Kitchen-only accountant) → login e-mail. */
export const ROLES = {
  Admin: 'kproof.admin@local',
  HR: 'kproof.hr@local',
  InventoryManager: 'kproof.inventorymanager@local',
  Storekeeper: 'kproof.storekeeper@local',
  KitchenManager: 'kproof.kitchenmanager@local',
  Cook: 'kproof.cook@local',
  Accountant: 'kproof.accountant@local',
  KitchenAccountant: 'kproof.kitchenaccountant@local',
  FinanceManager: 'kproof.financemanager@local',
};

const GUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

function password() {
  const v = process.env.AMS_TEST_PASSWORD;
  if (!v) throw new Error('AMS_TEST_PASSWORD is not set. Add it as an environment variable in the cloud environment settings.');
  return v;
}

export async function launch() {
  return chromium.launch({ headless: true });
}

/**
 * Opens a fresh context for `role`, logs in through `/login` and waits for the landing route.
 * Returns { context, page, net, role, landing } — `net` is the live list of recorded /api/ calls.
 */
export async function login(browser, role, { viewport = { width: 1440, height: 900 } } = {}) {
  const email = ROLES[role];
  if (!email) throw new Error(`unknown role ${role}`);
  const context = await browser.newContext({ viewport, locale: 'ar-EG' });
  const page = await context.newPage();
  const net = [];
  page.on('response', (res) => {
    const url = new URL(res.url());
    if (!url.pathname.startsWith('/api/')) return;
    net.push({ method: res.request().method(), path: url.pathname + url.search, status: res.status() });
  });

  await page.goto(`${WEB_URL}/login`);
  await page.getByLabel('اسم المستخدم أو البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور').fill(password());
  for (let attempt = 1; ; attempt++) {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'دخول' }).click(),
    ]);
    if (res.status() === 429 && attempt <= 5) {
      const retryAfter = Number.parseInt(res.headers()['retry-after'] ?? '', 10);
      const waitS = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 61;
      log(`${role}: login rate limited; waiting ${waitS}s (Retry-After)`);
      await sleep(waitS * 1000);
      continue;
    }
    if (res.status() !== 200) throw new Error(`${role}: login -> ${res.status()}`);
    break;
  }
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
  if (page.url().includes('/change-password')) throw new Error(`${role}: must change password (run the API's cloud-seed-users.sh)`);
  await page.waitForLoadState('networkidle');
  const landing = new URL(page.url()).pathname;
  return { context, page, net, role, landing };
}

/** The distinct GUIDs in the page's visible text (open drawers and dialogs included). */
export async function visibleGuids(page) {
  const text = await page.evaluate(() => document.body.innerText);
  return [...new Set(text.match(GUID) ?? [])];
}

/** Navigates within the SPA and waits for the network to settle. */
export async function visit(page, path) {
  await page.goto(`${WEB_URL}${path}`);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  return new URL(page.url()).pathname + new URL(page.url()).search;
}

/** The nav items the sidebar shows (labels), across every module rail entry the user can see. */
export async function navLabels(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-nav-id]')].map((e) => e.getAttribute('data-nav-id')));
}

/**
 * One proof run: `step()` records role, action, URL, the /api/ statuses since the previous step and the
 * visible-GUID check; `finish()` prints the table and writes results/<name>.json (git-ignored, no secrets).
 */
export class Proof {
  constructor(name) {
    this.name = name;
    this.rows = [];
    this.failures = [];
    this.marks = new Map();
  }

  async step(session, action, { expectUrl, allow403 = false, extra } = {}) {
    const { page, net, role } = session;
    const from = this.marks.get(session) ?? 0;
    const calls = net.slice(from);
    this.marks.set(session, net.length);
    const url = new URL(page.url()).pathname + new URL(page.url()).search;
    const guids = await visibleGuids(page);
    const forbidden = calls.filter((c) => c.status === 403);
    const statuses = {};
    for (const c of calls) statuses[c.status] = (statuses[c.status] ?? 0) + 1;
    const row = { role, action, url, statuses, forbidden: forbidden.map((c) => `${c.method} ${c.path}`), guids, ...(extra ? { extra } : {}) };
    this.rows.push(row);
    const problems = [];
    if (!allow403 && forbidden.length) problems.push(`403 on ${row.forbidden.join(', ')}`);
    if (guids.length) problems.push(`visible GUIDs ${guids.join(', ')}`);
    if (expectUrl && !url.startsWith(expectUrl)) problems.push(`url ${url}, expected ${expectUrl}`);
    const server5xx = calls.filter((c) => c.status >= 500);
    if (server5xx.length) problems.push(`5xx on ${server5xx.map((c) => `${c.method} ${c.path}`).join(', ')}`);
    if (problems.length) this.failures.push(`${role} / ${action}: ${problems.join('; ')}`);
    log(`${problems.length ? 'FAIL' : 'ok  '} ${role.padEnd(17)} ${action} → ${url} ${JSON.stringify(statuses)}${guids.length ? ' GUIDS!' : ''}`);
    return row;
  }

  fail(message) {
    this.failures.push(message);
    log(`FAIL ${message}`);
  }

  finish() {
    const dir = join(HERE, 'results');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${this.name}.json`), JSON.stringify({ rows: this.rows, failures: this.failures }, null, 2));
    log(`${this.name}: ${this.rows.length} steps, ${this.failures.length} failures`);
    for (const f of this.failures) log(`  - ${f}`);
    if (this.failures.length) process.exitCode = 1;
  }
}

// `node e2e/cloud/login.mjs <Role> [<Role> …]` — a smoke check: logs each role in and prints its landing route.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
  const browser = await launch();
  const proof = new Proof('login');
  try {
    for (const role of roles) {
      const s = await login(browser, role);
      await proof.step(s, 'login', {});
      log(`${role}: landing ${s.landing}`);
      await s.context.close();
    }
  } finally {
    await browser.close();
    proof.finish();
  }
}
