// Brand proof: the association's name «رواد» («رواد للأعمال الخيرية») and its logo everywhere the brand shows.
//   1. Signed out: the tab title, the favicon set served (ico + 192 + apple-touch), the sign-in panel's drawn logo
//      beside the association's name; axe 0 serious; the old placeholder name «جمعية الأمل» nowhere.
//   2. Signed in (Admin, 1440): the sidebar logo is a 27×50 drawing (no picture) beside «رواد» / «للأعمال الخيرية».
//   3. The collapsed rail (1100): only the logo shows, the same drawing.
//   4. /design-system (full logo + mark sample) and /departments (the org-chart root) carry the new name.
//   5. On paper (print media) a report's letterhead shows the logo beside «رواد للأعمال الخيرية».
// Screenshots: e2e/cloud/out/brand-{login,sidebar,rail,design-system,print}-*.png.
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, plainText, Proof, visit, WEB_URL } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
mkdirSync(OUT, { recursive: true });
const proof = new Proof('brand');
const browser = await launch();

const OLD_NAME = 'الأمل';
const TITLE = 'رواد — نظام إدارة الجمعية';

/** { loaded, w, h } of the first element matching `sel` (an <img>): decoded and its rendered size. */
const imgState = (page, sel) =>
  page.locator(sel).first().evaluate((img) => {
    const r = img.getBoundingClientRect();
    return { loaded: img.complete && img.naturalWidth > 0, w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 };
  });
/** The drawn mark under `sel`: its rendered size, and how many pictures stand beside it in `within`. */
const markState = (page, sel, within) =>
  page.evaluate(([s, w]) => {
    const r = document.querySelector(`${s} svg`)?.getBoundingClientRect();
    return { w: Math.round(r?.width ?? 0), h: Math.round(r?.height ?? 0), pictures: document.querySelectorAll(`${w} img`).length };
  }, [sel, within]);
const drawn = (m) => m.w === 27 && m.h === 50 && m.pictures === 0;
const bodyHasOldName = (page) => page.evaluate((old) => document.body.innerText.includes(old), OLD_NAME);

try {
  // ─── 1: signed out ────────────────────────────────────────────────────────────────────────────────────────────────
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  const page = await context.newPage();
  await page.goto(`${WEB_URL}/login`);
  const PANEL = '[data-testid="sign-in-panel"]';
  await page.locator(PANEL).waitFor();
  proof.check('tab title', (await page.title()) === TITLE, await page.title());
  for (const path of ['/favicon.ico', '/brand/icon-192.png', '/brand/apple-touch-icon.png', '/brand/rowad-logo.png']) {
    const res = await page.request.get(`${WEB_URL}${path}`);
    const type = res.headers()['content-type'] ?? '';
    proof.check(`served ${path}`, res.status() === 200 && type.startsWith('image/'), `${res.status()} ${type}`);
  }
  const icons = await page.$$eval('link[rel~="icon"], link[rel="apple-touch-icon"]', (ls) => ls.map((l) => l.getAttribute('href')));
  proof.check('favicon links', ['favicon.ico', 'brand/icon-192.png', 'brand/apple-touch-icon.png'].every((h) => icons.includes(h)), icons.join(', '));
  const mark = await markState(page, `${PANEL} ams-brand-mark`, 'app-login-page');
  proof.check('login: the logo is a 44×80 drawing, no picture', mark.w === 44 && mark.h === 80 && mark.pictures === 0, JSON.stringify(mark));
  const panelText = (await page.locator(PANEL).innerText()).replace(/\s+/g, ' ').trim();
  proof.check('login: the panel says «رواد للأعمال الخيرية» and «نظام إدارة الجمعية»', panelText.includes('رواد للأعمال الخيرية نظام إدارة الجمعية'), panelText);
  proof.check('login: no «جمعية الأمل»', !(await bodyHasOldName(page)));
  await proof.axe({ page, role: 'signed-out' }, '/login');
  await page.screenshot({ path: join(OUT, 'brand-login-1440.png') });
  await context.close();

  // ─── 2: the sidebar at 1440 ───────────────────────────────────────────────────────────────────────────────────────
  const adm = await login(browser, 'Admin');
  await proof.step(adm, 'login');
  const side = await markState(adm.page, '.sb__logo', 'app-sidebar');
  proof.check('sidebar: the logo is a 27×50 drawing, no picture', drawn(side), JSON.stringify(side));
  const brandText = (await adm.page.locator('.sb__brand-text').innerText()).replace(/\s+/g, ' ').trim();
  proof.check('sidebar: «رواد» / «للأعمال الخيرية»', brandText === 'رواد للأعمال الخيرية', brandText);
  proof.check('home: no «جمعية الأمل»', !(await bodyHasOldName(adm.page)));
  await adm.page.locator('.sb__brand').screenshot({ path: join(OUT, 'brand-sidebar-1440.png') });
  await adm.page.screenshot({ path: join(OUT, 'brand-home-1440.png') });

  // ─── 3: the collapsed rail ────────────────────────────────────────────────────────────────────────────────────────
  await adm.page.setViewportSize({ width: 1100, height: 900 });
  await adm.page.waitForTimeout(300);
  const rail = await markState(adm.page, '.sb__logo', 'app-sidebar');
  proof.check('rail @1100: the same drawing, no picture', drawn(rail), JSON.stringify(rail));
  proof.check('rail @1100: the name is hidden', !(await adm.page.locator('.sb__brand-text').isVisible()));
  await adm.page.screenshot({ path: join(OUT, 'brand-rail-1100.png') });
  await adm.page.setViewportSize({ width: 1440, height: 900 });

  // ─── 4: design system and the org chart ───────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/design-system');
  await proof.step(adm, 'open /design-system', { expectUrl: '/design-system' });
  const logo = await imgState(adm.page, '.ds__logo');
  proof.check('design system: full logo loaded (84×118)', logo.loaded && logo.w === 84 && logo.h === 118, JSON.stringify(logo));
  const dsMark = await markState(adm.page, '.ds__mark', '.ds__brand');
  proof.check('design system: mark sample drawn', drawn(dsMark), JSON.stringify(dsMark));
  proof.check('design system: no «جمعية الأمل»', !(await bodyHasOldName(adm.page)));
  await adm.page.screenshot({ path: join(OUT, 'brand-design-system-1440.png') });

  await visit(adm.page, '/departments');
  await proof.step(adm, 'open /departments', { expectUrl: '/departments' });
  const root = adm.page.getByText('رواد للأعمال الخيرية', { exact: true });
  await root.first().waitFor({ timeout: 10000 }).catch(() => {});
  proof.check('org chart root «رواد للأعمال الخيرية»', (await root.count()) > 0);
  proof.check('departments: no «جمعية الأمل»', !(await bodyHasOldName(adm.page)));

  // ─── 5: the print letterhead ──────────────────────────────────────────────────────────────────────────────────────
  await visit(adm.page, '/reports?m=finance&r=balances');
  await adm.page.locator('.ams-print__head').waitFor({ state: 'attached' });
  await proof.step(adm, 'open a report', { expectUrl: '/reports' });
  await adm.page.emulateMedia({ media: 'print' });
  // Only a document has the logo in its letterhead (`r2w2.mjs` looks at one); a report has it as the watermark.
  proof.check('print: no logo in the letterhead of a report', (await adm.page.locator('.ams-print__head .ams-print__logo').count()) === 0);
  proof.check('print: the logo is the watermark of a report', await adm.page.locator('.ams-print__sheet svg').isVisible());
  const org = plainText(await adm.page.locator('.ams-print__org').innerText()).trim();
  const saved = (await (await adm.page.request.get(`${WEB_URL}/api/organization/sign-in`)).json()).name;
  proof.check('print: the letterhead has the association\'s saved name, «… رواد للأعمال الخيرية»', org === saved && org.includes('رواد للأعمال الخيرية'), org);
  await adm.page.screenshot({ path: join(OUT, 'brand-print-a4.png') });
  await adm.page.emulateMedia({ media: 'screen' });
  await adm.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
  log('brand done');
}
