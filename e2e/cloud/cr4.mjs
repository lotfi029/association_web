// CR-WEB-4 proof — accessibility (A11Y-1, A11Y-2, WEB-7): a keyboard-only walk, axe on every state. Read-only (the
// reason dialog is dismissed, never confirmed). Run before the fix (failures quoted in PROGRESS) and after it.
//
// 1  A11Y-1: on the warehouses list (desktop width) Tab reaches a row, which shows a focus ring; Enter opens its drawer.
// 2  A11Y-2: the drawer is a named modal dialog; focus moves into it and Tab never leaves it.
// 3  WEB-7: in the drawer's keeper picker, Escape closes the list only; the next Escape closes the drawer.
// 4  A11Y-2: focus returns to the row that opened the drawer.
// 5  A11Y-2: the reason dialog (reject a pending leave) is named, traps focus, closes on Escape, gives focus back.
// 6  A11Y-2: Ctrl K search is named, traps focus, Escape closes it and focus returns.
// 7  CW-6 / C-3 (CR-WEB-FU-4): focus returns to the opener row after a save that reloads the list, in both orders —
//    (a) «حفظ» (the drawer stays open, the list reloads under it), then Escape; (b) «حفظ» with the PUT held back 1.5 s,
//    Escape at once, the reload lands after the close. Both end on the same `data-row-id` (a re-rendered, connected row).
//    The saves resend a KPROOF warehouse's own values (an edit, nothing deleted).

import { WEB_URL, Proof, launch, log, login } from './login.mjs';
import { sleep } from './crlib.mjs';
import { fileURLToPath } from 'node:url';

const proof = new Proof('cr4');
const browser = await launch();

const active = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return {
      tag: a?.tagName ?? null,
      row: !!a?.closest('tr.ams-table-row'),
      inDrawer: !!a?.closest('.ams-drawer'),
      inReason: !!a?.closest('.ams-reason-dialog'),
      inSearch: !!a?.closest('.sd'),
      outline: a ? getComputedStyle(a).outlineStyle : null,
      text: (a?.textContent ?? '').trim().slice(0, 30),
    };
  });

async function tabTo(page, test, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (test(await active(page))) return true;
  }
  return false;
}

async function dialogNamed(page, selector) {
  return page.evaluate((sel) => {
    const d = document.querySelector(sel);
    if (!d) return { found: false };
    const dialog = d.closest('[role="dialog"]') ?? (d.getAttribute('role') === 'dialog' ? d : null);
    const by = dialog?.getAttribute('aria-labelledby');
    return { found: true, role: !!dialog, modal: dialog?.getAttribute('aria-modal') === 'true', name: by ? document.getElementById(by)?.textContent?.trim() ?? null : dialog?.getAttribute('aria-label') ?? null };
  }, selector);
}

try {
  // ---- 1–4: warehouses list → drawer → picker
  const admin = await login(browser, 'Admin');
  const page = admin.page;
  await page.goto(`${WEB_URL}/settings?s=warehouses`);
  await page.waitForLoadState('networkidle');
  await page.locator('tr.ams-table-row').first().waitFor();
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  const reached = await tabTo(page, (a) => a.row);
  const onRow = await active(page);
  proof.check('A11Y-1: Tab reaches a list row', reached, JSON.stringify(onRow));
  proof.check('A11Y-1: the focused row shows a focus ring', reached && onRow.outline !== 'none', `outline-style ${onRow.outline}`);
  await page.screenshot({ path: fileURLToPath(new URL('./out/cr4-row-focus.png', import.meta.url)) }).catch(() => {});
  {
    // Before the fix no row is focusable: open the first one by mouse so the drawer / Escape cases still run.
    const rowText = reached ? onRow.text : (await page.locator('tr.ams-table-row').first().textContent()).trim().slice(0, 30);
    if (reached) await page.keyboard.press('Enter');
    else await page.locator('tr.ams-table-row').first().click();
    await page.locator('.ams-drawer').first().waitFor({ timeout: 5000 }).catch(() => {});
    await sleep(800);
    const opened = (await page.locator('.ams-drawer').count()) > 0;
    proof.check('A11Y-1: Enter opens the row', opened, '');
    if (opened) {
      const named = await dialogNamed(page, '.ams-drawer');
      proof.check('A11Y-2: the drawer is a named modal dialog', named.role && named.modal && !!named.name, JSON.stringify(named));
      const inside = await active(page);
      proof.check('A11Y-2: focus moves into the drawer', inside.inDrawer, JSON.stringify(inside));
      let escaped = 0;
      for (let i = 0; i < 25; i++) {
        await page.keyboard.press('Tab');
        if (!(await active(page)).inDrawer) escaped++;
      }
      proof.check('A11Y-2: Tab stays inside the drawer (25 presses)', escaped === 0, `${escaped} presses left the drawer`);
      await proof.axe(admin, 'cr4 drawer open');

      // WEB-7: the keeper picker.
      const keeperTab = page.locator('.ams-drawer [role="tab"]', { hasText: 'أمناء' }).first();
      if (await keeperTab.count()) await keeperTab.click();
      const picker = page.locator('.ams-drawer .ams-entity-picker__input').first();
      await picker.waitFor({ timeout: 8000 }).catch(() => {});
      if (await picker.count()) {
        await picker.focus();
        await sleep(400);
        const listOpen = (await page.locator('.ams-entity-picker__list').count()) > 0;
        await page.keyboard.press('Escape');
        await sleep(500);
        const listAfter = (await page.locator('.ams-entity-picker__list').count()) > 0;
        const drawerAfter = (await page.locator('.ams-drawer').count()) > 0;
        proof.check('WEB-7: Escape in an open picker closes the list, not the drawer', listOpen && !listAfter && drawerAfter, `list ${listOpen}→${listAfter}, drawer open ${drawerAfter}`);
      } else proof.fail(`WEB-7: no keeper picker found in the warehouse drawer (tabs: ${(await page.locator('.ams-drawer [role="tab"]').allTextContents()).join(' | ')})`);

      await page.keyboard.press('Escape');
      await sleep(600);
      const closed = (await page.locator('.ams-drawer').count()) === 0;
      const back = await active(page);
      proof.check('WEB-7: the next Escape closes the drawer', closed, '');
      proof.check('A11Y-2: focus returns to the row that opened it', closed && back.row && back.text === rowText, `${JSON.stringify(back)} (row «${rowText}»)`);
    }
  }

  // ---- 7: CW-6 / C-3 — focus after a save that reloads the list, both orders.
  {
    const kproofRow = page.locator('tr.ams-table-row', { hasText: 'KPROOF-' }).first();
    const rowId = await kproofRow.getAttribute('data-row-id');
    proof.check('C-3: rows carry data-row-id', !!rowId, `data-row-id ${rowId}`);
    // Before the fix the rows have no data-row-id: the same row is then matched by its text.
    const rowText = (await kproofRow.textContent()).trim().slice(0, 30);
    const focused = () =>
      page.evaluate(() => ({
        rowId: document.activeElement?.closest?.('[data-row-id]')?.getAttribute('data-row-id') ?? null,
        tag: document.activeElement?.tagName ?? null,
        connected: !!document.activeElement?.isConnected,
        text: (document.activeElement?.closest?.('tr.ams-table-row')?.textContent ?? '').trim().slice(0, 30),
      }));
    const sameRow = (f) => f.connected && (rowId ? f.rowId === rowId : f.tag === 'TR' && f.text === rowText);
    const rowLocator = () => (rowId ? page.locator(`tr.ams-table-row[data-row-id="${rowId}"]`) : page.locator('tr.ams-table-row', { hasText: rowText }).first());
    const openByKeyboard = async () => {
      await rowLocator().focus();
      await page.keyboard.press('Enter');
      await page.locator('.ams-drawer').first().waitFor({ timeout: 5000 });
      await sleep(600);
      await page.locator('.ams-drawer').getByRole('button', { name: 'تعديل' }).first().click();
    };
    const listReloaded = () => page.waitForResponse((r) => /\/api\/inventory\/warehouses(\?|$)/.test(new URL(r.url()).pathname + new URL(r.url()).search) && r.request().method() === 'GET', { timeout: 10000 });

    // (a) save, the list reloads under the open drawer, then Escape.
    {
      await openByKeyboard();
      const reloadedA = listReloaded();
      await page.locator('.ams-drawer').getByRole('button', { name: 'حفظ' }).first().click();
      await reloadedA;
      await sleep(800);
      await page.keyboard.press('Escape');
      await sleep(800);
      const a = await focused();
      proof.check('C-3 (a): save → reload → Escape: focus on the same row', sameRow(a) && (await page.locator('.ams-drawer').count()) === 0, JSON.stringify(a));

      // (b) close first, the reload lands after.
      await openByKeyboard();
      const hold = async (route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        await sleep(1500);
        return route.continue();
      };
      await page.route('**/api/inventory/warehouses/*', hold);
      const reloadedB = listReloaded();
      await page.locator('.ams-drawer').getByRole('button', { name: 'حفظ' }).first().click();
      await page.keyboard.press('Escape');
      await sleep(200);
      const closedFirst = (await page.locator('.ams-drawer').count()) === 0;
      await reloadedB;
      await sleep(1000);
      await page.unroute('**/api/inventory/warehouses/*', hold);
      const b = await focused();
      proof.check('C-3 (b): Escape before the reload, then the reload: focus on the same row', closedFirst && sameRow(b), `closed before the reload ${closedFirst}; ${JSON.stringify(b)}`);
    }
  }

  // ---- 6: Ctrl K search
  await page.locator('h1, .pagehead').first().click().catch(() => {});
  await page.locator('[data-testid="search-open"]').focus();
  await page.keyboard.press('Control+k');
  await page.locator('[data-testid="search-dialog"]').waitFor({ timeout: 5000 });
  await sleep(400);
  const sNamed = await dialogNamed(page, '[data-testid="search-dialog"]');
  proof.check('A11Y-2: the search is a named modal dialog', sNamed.role && sNamed.modal && !!sNamed.name, JSON.stringify(sNamed));
  let sEscaped = 0;
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    if (!(await active(page)).inSearch) sEscaped++;
  }
  proof.check('A11Y-2: Tab stays inside the search', sEscaped === 0, `${sEscaped} presses left it`);
  await proof.axe(admin, 'cr4 search open');
  await page.keyboard.press('Escape');
  await sleep(500);
  const sBack = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  proof.check('A11Y-2: Escape closes the search and focus returns to its trigger', (await page.locator('[data-testid="search-dialog"]').count()) === 0 && sBack === 'search-open', `focus on ${sBack}`);
  await admin.context.close();

  // ---- 5: the reason dialog (HR, a pending leave's «رفض» — dismissed, never confirmed)
  const hr = await login(browser, 'HR');
  await hr.page.goto(`${WEB_URL}/leaves`);
  await hr.page.waitForLoadState('networkidle');
  const reject = hr.page.locator('[data-testid="leave-pending"] button', { hasText: 'رفض' }).first();
  if (await reject.count()) {
    await reject.focus();
    await hr.page.keyboard.press('Enter');
    await hr.page.locator('.ams-reason-dialog').waitFor({ timeout: 5000 });
    await sleep(400);
    const rNamed = await dialogNamed(hr.page, '.ams-reason-dialog');
    proof.check('A11Y-2: the reason dialog is named by its title', rNamed.role && rNamed.modal && rNamed.name === 'رفض الطلب', JSON.stringify(rNamed));
    const rIn = await active(hr.page);
    proof.check('A11Y-2: focus moves into the reason dialog', rIn.inReason, JSON.stringify(rIn));
    let rEscaped = 0;
    for (let i = 0; i < 10; i++) {
      await hr.page.keyboard.press('Tab');
      if (!(await active(hr.page)).inReason) rEscaped++;
    }
    proof.check('A11Y-2: Tab stays inside the reason dialog', rEscaped === 0, `${rEscaped} presses left it`);
    await proof.axe(hr, 'cr4 reason dialog open');
    await hr.page.keyboard.press('Escape');
    await sleep(500);
    const rClosed = (await hr.page.locator('.ams-reason-dialog').count()) === 0;
    const rBack = await active(hr.page);
    proof.check('A11Y-2: Escape closes the reason dialog', rClosed, '');
    proof.check('A11Y-2: focus returns to «رفض»', rClosed && rBack.text === 'رفض', JSON.stringify(rBack));
  } else proof.fail('reason dialog: no pending leave with «رفض» for HR');
  await proof.axe(hr, 'cr4 leaves page');
  await hr.context.close();
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log('cr4 done');
  proof.finish();
}
