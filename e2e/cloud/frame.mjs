// The frame's live proof (association_docs#66): the menu and the top bar, as Admin and as the storekeeper, through the
// real /login. Read-only: the only things written are the browser's own menu width and collapse.
//   1. The menu, open and collapsed, shows the logo as one drawing in dark teal and no picture; it stays a drawing at 3x.
//   2. The menu lists exactly the modules and pages the role may open (`core/nav/ia.ts`).
//   3. The current page is marked in the open menu; its module takes the mark when it is closed by hand or collapsed.
//   4. The edge resizes by dragging and by the arrow keys, inside its limits, and the width survives a reload.
//   5. The top bar holds the search and the bell; on a phone the menu opens as a drawer, and «إغلاق» (44px) or
//      Escape closes it and gives focus back to the menu button. On a desktop there is no «إغلاق».
//   node e2e/cloud/frame.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { collectNav, expectedNav, latinWords, launch, log, login, Proof, readUntil, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('frame');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const TEAL = 'rgb(11, 63, 82)'; // --heading

/** A page inside a module that each role opens, with its module. */
const ROLES = [
  { role: 'Admin', path: '/kitchen/production', page: 'kprod', module: 'kit' },
  { role: 'Storekeeper', path: '/inventory/documents', page: 'docs', module: 'inv' },
];

const width = (page) => page.evaluate(() => Math.round(document.querySelector('app-sidebar').getBoundingClientRect().width));
const markState = (page) =>
  page.evaluate(() => {
    const side = document.querySelector('app-sidebar');
    const svg = side.querySelector('.sb__logo svg');
    const r = svg?.getBoundingClientRect();
    return { w: Math.round(r?.width ?? 0), h: Math.round(r?.height ?? 0), fill: svg && getComputedStyle(svg.querySelector('path')).fill, pictures: side.querySelectorAll('img').length };
  });
/** What the menu marks as current, among the things on screen. */
const current = (page) =>
  page.$$eval('app-sidebar [aria-current]', (els) =>
    els.filter((e) => e.offsetWidth > 0).map((e) => `${e.getAttribute('data-nav-id') ?? e.getAttribute('data-mod-id') ?? 'pin'}:${e.getAttribute('aria-current')}`),
  );

const closeButton = (page) => page.locator('app-sidebar').getByRole('button', { name: 'إغلاق', exact: true });

async function checkMark(s, when) {
  const m = await markState(s.page);
  proof.check(`${s.role}: ${when}: the logo is a 27×50 drawing in dark teal, no picture`, eq(m, { w: 27, h: 50, fill: TEAL, pictures: 0 }), JSON.stringify(m));
}
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/frame-${s.role}-${name}.png` }) : null);

async function desk(browser, { role, path, page: pageId, module }) {
  const s = await login(browser, role, { deviceScaleFactor: 3 });
  const { page } = s;
  await visit(page, path);
  await checkMark(s, 'open');
  proof.check(`${role}: open: no «إغلاق» on a desktop`, (await closeButton(page).count()) === 0, '');
  const nav = await collectNav(page);
  const want = expectedNav((await tokenClaims(page)).permissions);
  proof.check(`${role}: the menu lists exactly the pages the role may open`, eq(nav.items, want), JSON.stringify(nav.items));
  proof.check(`${role}: open: the current page is marked`, eq(await current(page), [`${pageId}:page`]), (await current(page)).join(', '));
  await shot(s, 'open');
  await page.click(`[data-mod-id="${module}"]`);
  await proof.until(`${role}: its module takes the mark when closed by hand`, async () => eq(await current(page), [`${module}:true`]), async () => (await current(page)).join(', '));
  await page.click(`[data-mod-id="${module}"]`);
  await proof.until(`${role}: opened again, the page has the mark back`, async () => eq(await current(page), [`${pageId}:page`]), async () => (await current(page)).join(', '));
  await proof.axe(s, `${path} (menu open)`);

  // the edge: drag 44px into the page, then one arrow step each way
  const edge = page.locator('[data-testid="sb-resize"]');
  const box = await edge.boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 400);
  await page.mouse.down();
  await page.mouse.move(x - 44, 400, { steps: 4 });
  await page.mouse.up();
  await proof.until(`${role}: dragging the edge widens the menu by as much`, async () => (await width(page)) === 300, async () => `${await width(page)}px`);
  await edge.focus();
  await page.keyboard.press('ArrowLeft');
  const wider = await readUntil(() => width(page), (w) => w === 316);
  await page.keyboard.press('ArrowRight');
  await proof.until(`${role}: the arrow keys move the edge by 16px`, async () => wider === 316 && (await width(page)) === 300, async () => `${wider} → ${await width(page)}px`);
  await page.reload();
  await page.waitForLoadState('networkidle');
  proof.check(`${role}: the width survives a reload`, (await width(page)) === 300, `${await width(page)}px`);

  // collapsed
  await page.click('[data-testid="sb-collapse"] button');
  await page.waitForTimeout(300);
  await proof.until(`${role}: the menu collapses to 72px of icons`, async () => (await width(page)) === 72, async () => `${await width(page)}px`);
  await checkMark(s, 'collapsed');
  proof.check(`${role}: collapsed: no «إغلاق» on a desktop`, (await closeButton(page).count()) === 0, '');
  proof.check(`${role}: collapsed: the module of the current page is announced as current`, eq(await current(page), [`${module}:true`]), (await current(page)).join(', '));
  await page.hover(`[data-mod-id="${module}"]`);
  await page.locator('[data-testid="sb-flyout"]').waitFor();
  const inFlyout = await page.$$eval('[data-testid="sb-flyout"] [aria-current="page"]', (els) => els.map((e) => e.getAttribute('data-flyout-nav-id')));
  proof.check(`${role}: collapsed: the module's list marks the page`, eq(inFlyout, [pageId]), inFlyout.join(', '));
  await shot(s, 'collapsed');
  await proof.axe(s, `${path} (menu collapsed, a list open)`);

  proof.check(`${role}: the top bar holds the search and the bell`, (await page.getByTestId('search-open').isVisible()) && (await page.getByTestId('bell').isVisible()), '');
  const latin = await latinWords(page, 'app-sidebar');
  proof.check(`${role}: the menu is Arabic only`, latin.length === 0, latin.join(', '));
  await proof.step(s, 'the frame on a desktop', { expectUrl: path });
  await s.context.close();
}

async function phone(browser, { role, path, page: pageId }) {
  const s = await login(browser, role, { viewport: { width: 390, height: 844 } });
  const { page } = s;
  await visit(page, path);
  await page.click('.tb__menu button');
  await page.waitForTimeout(400);
  await checkMark(s, 'phone');
  await proof.until(`${role}: phone: the drawer marks the current page`, async () => eq(await current(page), [`${pageId}:page`]), async () => (await current(page)).join(', '));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  proof.check(`${role}: phone: no sideways scroll`, wide <= 0, `${wide}px`);
  await shot(s, 'phone');
  await proof.axe(s, `${path} (phone, menu open)`);

  // «إغلاق», then Escape: each closes the drawer and gives focus back to the menu button
  const close = closeButton(page);
  const box = await close.boundingBox();
  proof.check(`${role}: phone: «إغلاق» is at least 44px both ways`, box?.width >= 44 && box?.height >= 44, JSON.stringify(box));
  const closed = () =>
    page.evaluate(() => !document.querySelector('app-sidebar').classList.contains('app-sidebar--open') && document.activeElement === document.querySelector('.tb__menu button'));
  await close.click();
  await page.waitForTimeout(400);
  await proof.until(`${role}: phone: «إغلاق» closes the menu, focus back on «القائمة»`, closed);
  await page.click('.tb__menu button');
  await page.waitForTimeout(400);
  await page.locator('[data-nav-id="home"]').focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await proof.until(`${role}: phone: Escape closes the menu, focus back on «القائمة»`, closed);
  await proof.step(s, 'the menu on a phone', { expectUrl: path });
  await s.context.close();
}

const browser = await launch();
try {
  for (const r of ROLES) {
    await desk(browser, r);
    await phone(browser, r);
  }
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
