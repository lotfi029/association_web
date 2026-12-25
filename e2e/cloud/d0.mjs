// D0 live proof (design v2: tokens, fonts, UI kit — docs/DESIGN-V2-PLAN.md §2 D0).
//   1. /design-system renders every ui/ component (each selector present and visible), the v2 additions included
//      (tabs, page header, stat card, attention list, stepper); the tabs are an ARIA tablist driven by the arrow keys.
//   2. axe (WCAG 2.x A/AA): 0 serious/critical on /design-system and on the signed-in HR pages.
//   3. Tokens live: the page canvas is --bg #F5F3EE, the primary button #0E7C86 with white text, the table head
//      #F1F7F6, and <html> is pinned light (D-6) — no theme toggle anywhere.
//   4. Offline fonts (D-7): with fonts.googleapis.com / fonts.gstatic.com aborted, IBM Plex Sans Arabic loads from
//      /fonts/…woff2 (document.fonts.check true), Tajawal and Inter are gone (DS), and nothing asked Google.
//   5. The responsive sweep (390/768/1440, no horizontal page scroll) and the HR regression as Admin.
// A screenshot of /design-system at 1440 goes to e2e/cloud/out/d0-design-system-1440.png (compared with the artboard).
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { latinWords, launch, log, login, Proof, signInOnPage, visit, WEB_URL } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
mkdirSync(OUT, { recursive: true });
const proof = new Proof('d0');
const browser = await launch();

const COMPONENTS = [
  'ams-button', 'ams-card', 'ams-pill', 'ams-icon', 'ams-field', 'ams-metric', 'ams-meter', 'ams-empty',
  'ams-permission-matrix', 'ams-paged-table', 'ams-entity-picker', 'ams-reason-dialog',
  'ams-status-flow', 'ams-file-drop', 'ams-use-by',
  // v2 additions
  'ams-tabs', 'ams-page-header', 'ams-stat-card', 'ams-attention-list', 'ams-stepper',
];

/** A fresh context, signed in as Admin (DS: /design-system needs sign-in), whose Google font hosts are aborted; records every request host. */
async function offlineContext() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const google = [];
  const fontFiles = [];
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => {
    google.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (u.pathname.startsWith('/fonts/')) fontFiles.push({ path: u.pathname, status: res.status() });
  });
  return { context, page, google, fontFiles, net: [], role: 'Admin' };
}

try {
  // ─── 1–4: /design-system, signed in, Google aborted ──────────────────────────────────────────────────────────────
  const s = await offlineContext();
  await s.page.goto(`${WEB_URL}/login`);
  await signInOnPage(s.page, 'Admin');
  await s.page.waitForLoadState('networkidle');
  await s.page.goto(`${WEB_URL}/design-system`);
  await s.page.waitForLoadState('networkidle');
  await s.page.waitForTimeout(500);
  await proof.step(s, 'open /design-system', { expectUrl: '/design-system' });

  for (const sel of COMPONENTS) {
    const count = await s.page.locator(sel).count();
    proof.check(`/design-system renders <${sel}>`, count > 0, `${count}`);
  }

  // Tabs: ARIA roles + keyboard.
  const tablist = s.page.locator('ams-tabs [role="tablist"]').first();
  const tabs = tablist.locator('[role="tab"]');
  proof.check('tabs: a tablist with 3 tabs, the first selected', (await tabs.count()) === 3 && (await tabs.nth(0).getAttribute('aria-selected')) === 'true');
  await tabs.nth(0).focus();
  await s.page.keyboard.press('ArrowLeft');
  await s.page.waitForTimeout(200);
  proof.check('tabs: ArrowLeft (RTL next) selects and focuses the second tab',
    (await tabs.nth(1).getAttribute('aria-selected')) === 'true' && (await s.page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'tab');
  await s.page.keyboard.press('End');
  await s.page.waitForTimeout(200);
  proof.check('tabs: End selects the last tab', (await tabs.nth(2).getAttribute('aria-selected')) === 'true');

  // Stepper: current step marked.
  proof.check('stepper: one step aria-current="step"', (await s.page.locator('ams-stepper [aria-current="step"]').count()) === 1);

  // Attention list: an inline action emits.
  await s.page.locator('ams-attention-list button', { hasText: 'اعتماد' }).first().click();
  await s.page.waitForTimeout(200);
  proof.check('attention list: the inline «اعتماد» action fires', (await s.page.locator('text=آخر إجراء').count()) === 1);

  // A report of several pages that the server sorts: only the titles it sorts by have a mark, and a press sorts every row.
  const paged = s.page.locator('[data-testid="ds-report-paged"]');
  const titles = () => paged.locator('th').evaluateAll((els) => els.map((e) => `${e.textContent.trim()} ${e.getAttribute('aria-sort')}`));
  const figures = async () => (await paged.locator('tbody tr td:nth-child(2)').allInnerTexts()).map((t) => t.trim());
  proof.check('paged report: ↕ on the titles that sort, the other one plain', (await titles()).join() === 'الصنف↕ none,الرصيد↕ none,الحالة null', (await titles()).join());
  await paged.getByRole('button', { name: 'التالي', exact: true }).click();
  await proof.until('paged report: its second page', async () => (await figures()).join() === '9,60', async () => (await figures()).join());
  await paged.locator('th button', { hasText: 'الرصيد' }).click();
  await proof.until('paged report: a title sorts all its rows upwards, from page 1', async () => (await figures()).join() === '9,18,60' && (await titles())[1] === 'الرصيد↑ ascending', async () => (await figures()).join());
  await paged.locator('th button', { hasText: 'الرصيد' }).click();
  await proof.until('paged report: pressed again, downwards', async () => (await figures()).join() === '120,75,60' && (await titles())[1] === 'الرصيد↓ descending', async () => (await figures()).join());

  // Tokens.
  const tokens = await s.page.evaluate(() => {
    const cs = (el) => getComputedStyle(el);
    const primary = document.querySelector('.ams-btn--primary');
    const th = document.querySelector('ams-paged-table th');
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      canvas: cs(document.querySelector('.ds')).backgroundColor,
      body: cs(document.body).fontFamily,
      primaryBg: primary ? cs(primary).backgroundColor : null,
      primaryFg: primary ? cs(primary).color : null,
      thBg: th ? cs(th).backgroundColor : null,
      accentVar: cs(document.documentElement).getPropertyValue('--accent').trim(),
    };
  });
  proof.check('D-6: <html data-theme="light">', tokens.theme === 'light', tokens.theme);
  proof.check('token: page canvas --bg #F5F3EE', tokens.canvas === 'rgb(245, 243, 238)', tokens.canvas);
  proof.check('token: --accent #0e7c86', tokens.accentVar === '#0e7c86', tokens.accentVar);
  proof.check('primary button #0E7C86 with white text', tokens.primaryBg === 'rgb(14, 124, 134)' && tokens.primaryFg === 'rgb(255, 255, 255)', `${tokens.primaryBg} / ${tokens.primaryFg}`);
  proof.check('table head --th-bg #F1F7F6', tokens.thBg === 'rgb(241, 247, 246)', tokens.thBg);
  proof.check('body font stack starts with IBM Plex Sans Arabic', /^"?IBM Plex Sans Arabic/.test(tokens.body), tokens.body);
  proof.check('no theme toggle on the page', (await s.page.locator('button', { hasText: /^(داكن|فاتح)$/ }).count()) === 0);

  // Fonts.
  await s.page.evaluate(() => document.fonts.ready);
  const fonts = await s.page.evaluate(async () => {
    await Promise.all([document.fonts.load('400 16px "IBM Plex Sans Arabic"', 'نص'), document.fonts.load('700 16px "IBM Plex Sans Arabic"', 'نص'), document.fonts.load('400 16px "IBM Plex Sans Arabic"', '123')]);
    const loaded = [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/"/g, '')} ${f.weight}`);
    return {
      text: document.fonts.check('16px "IBM Plex Sans Arabic"', 'نص'),
      digits: document.fonts.check('16px "IBM Plex Sans Arabic"', '123'),
      loaded: [...new Set(loaded)],
      old: [...document.fonts].some((f) => /Tajawal|Inter/.test(f.family)),
    };
  });
  proof.check('DS: Plex loaded for Arabic (document.fonts.check)', fonts.text, fonts.loaded.join(', '));
  proof.check('DS: Plex loaded for digits', fonts.digits);
  proof.check('DS: no Tajawal or Inter @font-face left', !fonts.old);
  const plexFiles = s.fontFiles.filter((f) => f.path.startsWith('/fonts/ibm-plex-sans-arabic/'));
  proof.check('DS: Plex woff2 served from /fonts/ibm-plex-sans-arabic (all 200)', plexFiles.length > 0 && plexFiles.every((f) => f.status === 200), `${plexFiles.length} files`);
  proof.check('D-7: 0 requests to Google fonts', s.google.length === 0, `${s.google.length}`);

  // axe + sweep + screenshot.
  await proof.axe(s, '/design-system');
  await s.page.screenshot({ path: join(OUT, 'd0-design-system-full.png'), fullPage: true });
  await proof.sweep(s, 'd0-design-system', {});
  await s.context.close();

  // ─── 5: HR regression as Admin (+ axe, Latin, sweep on the signed-in pages) ────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  await proof.step(adm, 'login');
  for (const path of ['/employees', '/departments', '/roles']) {
    await visit(adm.page, path);
    await proof.step(adm, `HR regression ${path}`, { expectUrl: path });
    const words = await latinWords(adm.page);
    proof.check(`Arabic-only: ${path}`, words.length === 0, words.join(', ') || 'none');
    await proof.axe(adm, path);
  }
  await visit(adm.page, '/employees');
  await proof.sweep(adm, 'd0-employees', { table: true });
  await adm.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
  log('d0 done');
}
