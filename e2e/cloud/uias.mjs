// Linux cloud container only. UIA-S live proof: the collapsible sidebar, the rail flyouts and the pins, through the real
// /login, zero 403, no GUID. Read-only apart from the browser's own localStorage.
//   node e2e/cloud/uias.mjs
import { launch, log, login, Proof, visit } from './login.mjs';

const proof = new Proof('uias');
const browser = await launch();
const sidebarWidth = (page) => page.evaluate(() => document.querySelector('app-sidebar').getBoundingClientRect().width);
const stored = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);
const flyoutBox = (page) =>
  page.evaluate(() => {
    const f = document.querySelector('[data-testid="sb-flyout"]')?.getBoundingClientRect();
    const s = document.querySelector('app-sidebar').getBoundingClientRect();
    return f ? { left: f.left, right: f.right, top: f.top, bottom: f.bottom, sbLeft: s.left, vh: innerHeight, vw: innerWidth } : null;
  });
/** The signed-in employee's id (the token's `sub`), read in the page from its own stored token - never printed. */
const pinsKey = (page) =>
  page.evaluate(async () => {
    const token = (await window.__amsAccessToken());
    const json = atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    return `ams.sidebar.pins.${JSON.parse(json).sub}`;
  });
const focusedNav = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a?.getAttribute('data-mod-id') ?? a?.getAttribute('data-flyout-nav-id') ?? a?.getAttribute('data-nav-id') ?? a?.tagName;
  });

try {
  // ─── Admin, 1440: collapse, reload, still collapsed ───────────────────────────────────────────────────────────────
  {
    const s = await login(browser, 'Admin');
    await visit(s.page, '/home');
    proof.check('1440: expanded by default (256px), the button says «طي القائمة»', (await sidebarWidth(s.page)) === 256 && (await s.page.textContent('[data-testid="sb-collapse"]')).trim() === 'طي القائمة', String(await sidebarWidth(s.page)));
    await s.page.click('[data-testid="sb-collapse"]');
    await s.page.waitForTimeout(300);
    proof.check('collapse: a 72px rail, `.shell--rail`, `ams.sidebar.collapsed` = true', (await sidebarWidth(s.page)) === 72 && (await s.page.locator('app-shell.shell--rail').count()) === 1 && (await stored(s.page, 'ams.sidebar.collapsed')) === 'true', `${await sidebarWidth(s.page)}px, stored ${await stored(s.page, 'ams.sidebar.collapsed')}`);
    await s.page.reload();
    await s.page.waitForLoadState('networkidle');
    proof.check('reload: still collapsed, the button says «توسيع القائمة»', (await sidebarWidth(s.page)) === 72 && (await s.page.textContent('[data-testid="sb-collapse"]')).trim() === 'توسيع القائمة', String(await sidebarWidth(s.page)));
    const dots = await s.page.$$eval('[data-mod-id] .sb__dot', (els) => els.filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.closest('[data-mod-id]').getAttribute('data-mod-id')));
    proof.check('rail: a gold dot on each module with pending work', dots.length > 0, dots.join(', '));
    const nav = await s.page.$$eval('[data-nav-id]', (els) => els.map((e) => e.getAttribute('data-nav-id')));
    proof.check('rail: every data-nav-id still in the DOM, once each [W3]', nav.length > 20 && new Set(nav).size === nav.length, `${nav.length} ids`);
    await proof.step(s, 'collapsed at 1440, reloaded', { expectUrl: '/home' });

    // keyboard only: Tab to المطبخ, Enter, ↓ to الإنتاج, Enter
    await s.page.locator('body').click({ position: { x: 600, y: 500 } });
    await s.page.evaluate(() => document.activeElement?.blur());
    let tabs = 0;
    while ((await focusedNav(s.page)) !== 'kit' && tabs < 60) {
      await s.page.keyboard.press('Tab');
      tabs++;
    }
    proof.check(`keyboard: Tab reaches «المطبخ» (${tabs} presses)`, (await focusedNav(s.page)) === 'kit', String(await focusedNav(s.page)));
    await s.page.keyboard.press('Enter');
    await s.page.waitForTimeout(200);
    proof.check('keyboard: Enter opens the menu and focuses its first page', (await s.page.getAttribute('[data-mod-id="kit"]', 'aria-expanded')) === 'true' && (await focusedNav(s.page)) === 'ktoday', String(await focusedNav(s.page)));
    await s.page.keyboard.press('ArrowDown');
    proof.check('keyboard: ↓ moves to «الإنتاج»', (await focusedNav(s.page)) === 'kprod', String(await focusedNav(s.page)));
    await Promise.all([s.page.waitForURL(/\/kitchen\/production/), s.page.keyboard.press('Enter')]);
    await s.page.waitForLoadState('networkidle');
    proof.check('keyboard: Enter opens /kitchen/production and the menu closes', (await s.page.locator('[data-testid="sb-flyout"]').count()) === 0, s.page.url());
    await proof.step(s, 'keyboard: المطبخ › الإنتاج', { expectUrl: '/kitchen/production' });
    // Escape returns focus to the module button and the menu stays closed
    await s.page.focus('[data-mod-id="inv"]');
    await s.page.keyboard.press('ArrowDown');
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(200);
    proof.check('keyboard: Escape closes the menu, focus back on «المخزون»', (await s.page.locator('[data-testid="sb-flyout"]').count()) === 0 && (await focusedNav(s.page)) === 'inv', String(await focusedNav(s.page)));

    // expand, pin two pages, reload
    await s.page.click('[data-testid="sb-collapse"]');
    await s.page.waitForTimeout(300);
    for (const [mod, id] of [['kit', 'kprod'], ['fin', 'floan']]) {
      if ((await s.page.getAttribute(`[data-mod-id="${mod}"]`, 'aria-expanded')) !== 'true') await s.page.click(`[data-mod-id="${mod}"]`);
      const row = s.page.locator(`[data-nav-id="${id}"]`).locator('xpath=..');
      await row.hover();
      await row.locator('.sb__pin').click();
    }
    const key = await pinsKey(s.page);
    await s.page.reload();
    await s.page.waitForLoadState('networkidle');
    const pins = await s.page.$$eval('[data-pin-nav-id]', (els) => els.map((e) => e.getAttribute('data-pin-nav-id')));
    proof.check('pins: two pages pinned survive a reload under «المثبّتة»', JSON.stringify(pins) === '["kprod","floan"]' && (await s.page.locator('[data-testid="sb-pins"]').isVisible()), `${pins.join(', ')}; stored ${await stored(s.page, key)}`);
    await Promise.all([s.page.waitForURL(/\/finance\/loans/), s.page.click('[data-pin-nav-id="floan"]')]);
    await s.page.waitForLoadState('networkidle');
    await proof.step(s, 'pins: «القرض الحسن» opened from «المثبّتة»', { expectUrl: '/finance/loans' });
    await s.page.click('[data-testid="sb-collapse"]');
    await s.page.waitForTimeout(300);
    proof.check('pins: «المثبّتة» is hidden in the rail', !(await s.page.locator('[data-testid="sb-pins"]').isVisible()), '');
    await s.page.click('[data-testid="sb-collapse"]');

    // the forced rail at 1100: the last module's menu stays inside the viewport and outside the sidebar [V4]
    for (const height of [900, 600]) {
      await s.page.setViewportSize({ width: 1100, height });
      await visit(s.page, '/home');
      proof.check(`1100×${height}: the rail is forced (72px) and the collapse button hidden`, (await sidebarWidth(s.page)) === 72 && !(await s.page.locator('[data-testid="sb-collapse"]').isVisible()), String(await sidebarWidth(s.page)));
      const last = await s.page.$$eval('[data-mod-id]', (els) => els.at(-1).getAttribute('data-mod-id'));
      await s.page.hover(`[data-mod-id="${last}"]`);
      await s.page.waitForTimeout(400);
      const box = await flyoutBox(s.page);
      const inside = box && box.top >= 0 && box.bottom <= box.vh && box.left >= 0 && box.right <= box.sbLeft;
      proof.check(`1100×${height}: the last module's («${last}») menu is whole and beside the rail`, Boolean(inside), JSON.stringify(box));
      await s.page.screenshot({ path: new URL(`./out/uias-flyout-1100x${height}.png`, import.meta.url).pathname });
    }
    for (const path of ['/inventory/documents', '/finance/transactions', '/beneficiaries']) { // INV3-W: V3 «المستندات» (INV2-S8 was /inventory/stock-entries)
      await visit(s.page, path);
      await s.page.hover('[data-mod-id="kit"]');
      await s.page.waitForTimeout(400);
      await proof.axe(s, `${path} (rail, a menu open)`);
    }
    // no nav control carries an aria-label (Playwright's getByLabel would then find it beside a form field)
    const labelled = await s.page.$$eval('app-sidebar [aria-label]', (els) => els.map((e) => e.getAttribute('aria-label')));
    proof.check('rail: only the nav and sign-out carry an aria-label', labelled.length === 2, JSON.stringify(labelled));
    // the menu shows each page's own count (the rail hides only the scroll area's badges)
    const flyoutBadges = await s.page.$$eval('[data-testid="sb-flyout"] .sb__badge', (els) => els.filter((e) => e.offsetWidth > 0).length);
    const listedBadges = await s.page.$$eval('[data-group-id="kit"] .sb__sub .sb__badge', (els) => els.length);
    proof.check('rail: the menu shows its pages\' badges', flyoutBadges === listedBadges && listedBadges > 0, `${flyoutBadges} of ${listedBadges}`);
    await s.page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ['/home', '/kitchen/production', '/finance/transactions']) {
      await visit(s.page, path);
      await proof.sweep(s, `uias${path.replaceAll('/', '-')}`);
    }
    await proof.step(s, 'sweeps + axe');
    await s.context.close();
  }

  // ─── Storekeeper: a stored pin the role can't open is dropped ─────────────────────────────────────────────────────
  {
    const s = await login(browser, 'Storekeeper');
    await visit(s.page, '/home');
    const key = await pinsKey(s.page);
    // INV3-W: V3's «المستندات» page id is `docs` (INV2's stock entries page was `invdocs`, gone).
    await s.page.evaluate((k) => localStorage.setItem(k, JSON.stringify(['kprod', 'docs'])), key);
    await s.page.reload();
    await s.page.waitForLoadState('networkidle');
    const pins = await s.page.$$eval('[data-pin-nav-id]', (els) => els.map((e) => e.getAttribute('data-pin-nav-id')));
    proof.check('Storekeeper: a pin to «الإنتاج» (not allowed) is dropped and the stored list rewritten', JSON.stringify(pins) === '["docs"]' && (await stored(s.page, key)) === '["docs"]', `${pins.join(', ')}; stored ${await stored(s.page, key)}`);
    await proof.step(s, 'Storekeeper pins', { expectUrl: '/home' });
    await s.context.close();
  }

  // ─── storage that throws: the sidebar keys only (the session's own tokens must still work) ────────────────────────
  {
    const s = await login(browser, 'Admin');
    const errors = [];
    s.page.on('pageerror', (e) => errors.push(e.message));
    await s.context.addInitScript(() => {
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      Storage.prototype.getItem = function (k) {
        if (String(k).startsWith('ams.sidebar.')) throw new Error('blocked');
        return get.call(this, k);
      };
      Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith('ams.sidebar.')) throw new Error('blocked');
        return set.call(this, k, v);
      };
    });
    await visit(s.page, '/home');
    await s.page.click('[data-testid="sb-collapse"]');
    await s.page.waitForTimeout(300);
    const collapsedNow = await sidebarWidth(s.page);
    await s.page.reload();
    await s.page.waitForLoadState('networkidle');
    proof.check('storage blocked: collapse works for the page, a reload opens expanded, no pins, no page error', collapsedNow === 72 && (await sidebarWidth(s.page)) === 256 && (await s.page.locator('[data-pin-nav-id]').count()) === 0 && errors.length === 0, `${collapsedNow} → ${await sidebarWidth(s.page)}px; errors ${errors.join(' | ')}`);
    await proof.step(s, 'storage blocked', { expectUrl: '/home' });
    await s.context.close();
  }

  // ─── 390: the drawer from the topbar, as before ───────────────────────────────────────────────────────────────────
  {
    const s = await login(browser, 'Admin', { viewport: { width: 390, height: 844 } });
    await visit(s.page, '/home');
    proof.check('390: no collapse button, the drawer closed', !(await s.page.locator('[data-testid="sb-collapse"]').isVisible()) && (await s.page.locator('app-sidebar.app-sidebar--open').count()) === 0, '');
    // Up to 900px the menu lists one module: the one chosen in the bottom bar (HR-REDESIGN D4).
    await s.page.click('[data-mod-tab="kit"]');
    await s.page.waitForLoadState('networkidle');
    await s.page.click('.tb__menu button');
    await s.page.waitForTimeout(300);
    proof.check('390: «القائمة» opens the drawer at full width (256px)', (await s.page.locator('app-sidebar.app-sidebar--open').count()) === 1 && (await sidebarWidth(s.page)) === 256, String(await sidebarWidth(s.page)));
    await Promise.all([s.page.waitForURL(/\/kitchen\/production/), s.page.click('[data-nav-id="kprod"]')]);
    await s.page.waitForTimeout(400);
    proof.check('390: a drawer link navigates and closes the drawer', (await s.page.locator('app-sidebar.app-sidebar--open').count()) === 0, s.page.url());
    await s.page.screenshot({ path: new URL('./out/uias-drawer-390.png', import.meta.url).pathname });
    await proof.step(s, 'drawer at 390', { expectUrl: '/kitchen/production' });
    await s.context.close();
  }
} catch (e) {
  proof.fail(`aborted: ${e.message.split('\n')[0]}`);
  log(e.stack);
} finally {
  await browser.close();
  proof.finish();
}
