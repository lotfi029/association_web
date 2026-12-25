// Linux cloud container only. J (design J, INVENTORY-KITCHEN-J-PLAN.md W4): every Inventory and Kitchen nav page as Admin,
// InventoryManager, Storekeeper, KitchenManager and Cook at 390 / 768 / 1180 / 1440 -
//   1. no horizontal page scroll;  2. nothing on the left (the sidebar, when shown, hugs the right edge);
//   3. the compact density (data-density=compact) is on the Inventory pages and on no kitchen page;  4. at 390 the bottom module bar is visible;
//   5. axe serious/critical = 0;  6. no 403 / 5xx on any /api/ call;  7. a screenshot per (page, width) for one role into
//   e2e/out/j/ (beside the design/j artboards).
// Then the J checks: «إعداد المخزون» shows codes read-only and order cells, the old setup URLs redirect, the documents
// record window opens from a row and closes on Escape, the item page renders the lending action only for a lending item
// AND Inventory.Lending.Manage. Read-only except the screenshots.  node e2e/cloud/j.mjs [--roles Admin,Cook] [--widths 390,1440]
import { axeCheck, collectNav, launch, log, login, visit, WEB_URL } from './login.mjs';

const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1].split(',') : dflt;
};
const ROLES = arg('--roles', ['Admin', 'InventoryManager', 'Storekeeper', 'KitchenManager', 'Cook']);
const WIDTHS = arg('--widths', ['390', '768', '1180', '1440']).map(Number);
const failures = [];
const fail = (msg) => {
  failures.push(msg);
  log(`FAIL ${msg}`);
};

function layoutAudit() {
  const doc = document.documentElement;
  const overflow = doc.scrollWidth > doc.clientWidth + 1;
  const sb = document.querySelector('app-sidebar .sb, app-sidebar aside, app-sidebar nav');
  let sidebarLeft = false;
  if (sb) {
    const r = sb.getBoundingClientRect();
    const visible = r.width > 0 && getComputedStyle(sb).visibility !== 'hidden' && r.right > 0 && r.left < innerWidth;
    sidebarLeft = visible && r.left < 4 && r.right < innerWidth - 4;
  }
  const density = document.querySelector('#main')?.getAttribute('data-density');
  const bar = document.querySelector('[data-testid="module-bar"]');
  const barShown = !!bar && getComputedStyle(bar).display !== 'none';
  return { overflow, sidebarLeft, density, barShown };
}

const browser = await launch();
for (const role of ROLES) {
  for (const width of WIDTHS) {
    const { context, page, net } = await login(browser, role, { viewport: { width, height: width < 800 ? 844 : 900 } });
    const nav = await collectNav(page);
    const paths = Object.values(nav.hrefs).filter((h) => h && (h.startsWith('/inventory') || h.startsWith('/kitchen')));
    for (const path of [...new Set(paths)]) {
      const before = net.length;
      await visit(page, path);
      const a = await page.evaluate(layoutAudit);
      if (a.overflow) fail(`${role} ${width} ${path}: horizontal page scroll`);
      if (a.sidebarLeft) fail(`${role} ${width} ${path}: sidebar on the left`);
      const density = path.startsWith('/inventory') ? 'compact' : null;
      if (a.density !== density) fail(`${role} ${width} ${path}: density ${a.density}, want ${density}`);
      if (width <= 900 && !a.barShown) fail(`${role} ${width} ${path}: no bottom module bar`);
      if (width > 900 && a.barShown) fail(`${role} ${width} ${path}: module bar shown above 900`);
      const bad = net.slice(before).filter((c) => c.status === 403 || c.status >= 500);
      for (const c of bad) fail(`${role} ${width} ${path}: ${c.status} ${c.url}`);
      if (width === 1440 || width === 390) {
        const v = await axeCheck(page);
        for (const x of v) fail(`${role} ${width} ${path}: axe ${x.impact} ${x.id} ${x.nodes.join(' | ')}`);
      }
      if (role === 'Admin') {
        const name = path.replace(/[/?=&]+/g, '_').replace(/^_/, '');
        await page.screenshot({ path: `e2e/out/j/${name}-${width}.png`, fullPage: false });
      }
    }
    log(`${role} ${width}: ${paths.length} pages`);
    await context.close();
  }
}

// ---- J checks (Admin, 1440) ----
{
  const { context, page } = await login(browser, 'Admin');
  // J5: codes read-only + order cells on every setup tab
  await visit(page, '/inventory/items?tab=uoms');
  const codes = await page.locator('[data-testid="uom-code"]').allInnerTexts();
  if (!codes.length || !codes.every((c) => /^UOM-\d{4}$/.test(c.trim()) || c.trim() === '—')) fail(`setup uoms: codes ${codes.slice(0, 3)}`);
  if ((await page.locator('[data-testid="order-up"]').count()) === 0) fail('setup uoms: no order buttons');
  await visit(page, '/inventory/items?tab=groups');
  if ((await page.locator('[data-testid="group-code"]').count()) === 0) fail('setup groups: no codes');
  await visit(page, '/inventory/setup?tab=warehouses');
  if ((await page.locator('input[aria-label="الكود"], [data-testid="wh-code-input"]').count()) > 0) fail('setup warehouses: an editable code');
  // redirects (D-5)
  for (const [from, to] of [
    ['/settings?s=warehouses', '/inventory/setup?tab=warehouses'],
    ['/settings?s=inventory', '/inventory/setup?tab=settings'],
    ['/inventory/items?tab=uoms', '/inventory/items?tab=uoms'],
    ['/inventory/items?tab=groups', '/inventory/items?tab=groups'],
    ['/inventory/items?tab=attributes', '/inventory/items?tab=attributes'],
  ]) {
    const at = await visit(page, from);
    if (at !== to) fail(`redirect ${from} → ${at} (want ${to})`);
  }
  // J2: a row opens the floating record window; Escape closes it
  await visit(page, '/inventory/documents');
  const row = page.locator('ams-paged-table tbody tr').first();
  if (await row.count()) {
    await row.click();
    const win = page.locator('[data-testid="doc-record-window"]');
    await win.waitFor({ timeout: 5000 }).catch(() => fail('documents: no record window'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    if (await win.isVisible().catch(() => false)) fail('documents: record window not closed by Escape');
  } else log('documents: no rows to open (skipped)');
  // D-9: lending action only for a lending item + permission
  const items = await page.evaluate(async () => (await fetch('/api/inventory/items?pageSize=200', { headers: { authorization: `Bearer ${(await window.__amsAccessToken())}` } })).json());
  const lend = items.find?.((i) => i.isLendable);
  const plain = items.find?.((i) => !i.isLendable && i.kind !== 'Template');
  if (lend) {
    await visit(page, `/inventory/items/${lend.id}`);
    if ((await page.locator('[data-testid="item-lend"]').count()) !== 1) fail('item page: lending item without the lending action (Admin)');
  } else log('no lending item (skipped)');
  if (plain) {
    await visit(page, `/inventory/items/${plain.id}`);
    if ((await page.locator('[data-testid="item-lend"]').count()) !== 0) fail('item page: lending action rendered for a non-lending item');
    await visit(page, `/inventory/items/${plain.id}?section=links`);
    if ((await page.locator('[data-testid="connections-grid"]').count()) !== 1) fail('item page: no connections grid');
  }
  await context.close();
  if (lend) {
    const sk = await login(browser, 'Cook');
    await visit(sk.page, `/inventory/items/${lend.id}`);
    if ((await sk.page.locator('[data-testid="item-lend"]').count()) !== 0) fail('item page: lending action rendered without Lending.Manage (Cook)');
    await sk.context.close();
  }
}

await browser.close();
log(`J sweep: ${failures.length} failure(s) (${WEB_URL})`);
process.exit(failures.length ? 1 : 0);
