// BRD live proof (Beneficiaries redesign): no window of «المستفيدون والكفلاء» is centred. As Admin through the real /login,
// each form, step form, quick form and confirmation is opened on desktop and phone: it is the side window (a bottom sheet
// on a phone), inside the screen, resizable, and closes on Escape with nothing left behind. Nothing is saved in them; the
// family gets two KPROOF pictures when it has fewer than two, so that the window of a picture can be opened too.
//   node e2e/cloud/brd.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { client, must, tokenFor } from './api.mjs';
import { lib } from './chain.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('brd');
const family = lib.sql1(`select "FamilyId" from ben."Beneficiaries" where "FamilyId" is not null group by 1 order by count(*) desc limit 1`);
const id = (t) => `[data-testid="${t}"]`;
const f = `/beneficiaries/${family}`;
const PICTURE = `${id('att-images')} .att__thumb button`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5f0000000049454e44ae426082', 'hex');

/** The family has two pictures at least: what is missing is uploaded, and kept. */
async function twoPictures() {
  const path = `/api/families/${family}/attachments`;
  const have = (await must('Admin', 'GET', path)).filter((a) => a.isImage).length;
  for (let n = have + 1; n <= 2; n++) {
    const form = new FormData();
    form.append('title', `KPROOF-صورة ${n}`);
    form.append('file', new Blob([PNG], { type: 'image/png' }), `KPROOF-brd-${n}.png`);
    const r = await fetch(client.API_URL + path, { method: 'POST', headers: { Authorization: `Bearer ${await tokenFor('Admin')}` }, body: form });
    if (!r.ok) throw new Error(`picture upload -> ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
}
await twoPictures();

const WINDOWS = [
  ['family-create', '/beneficiaries', id('family-create-open')],
  ['families-filters', '/beneficiaries', id('filters-open')],
  ['family-status', f, id('family-status-open')],
  ['family-more', f, id('profile-more')],
  ['family-need-add', f, id('profile-need-add')],
  ['member-add', `${f}/members`, id('member-add')],
  ['family-head', `${f}/members`, id('restructure-head')],
  ['family-move', `${f}/members`, id('restructure-move')],
  ['family-merge', `${f}/members`, id('restructure-merge')],
  ['housing', `${f}/housing`, id('housing-edit')],
  ['research', `${f}/research`, id('research-edit')],
  ['family-picture', `${f}/records`, PICTURE],
  ['need-add', '/beneficiaries/needs', id('needs-add')],
  ['setting', '/beneficiaries/settings/edu', id('ben-settings-add-edu')],
  ['need-category', '/beneficiaries/settings/tree', id('need-add-root')],
  ['sponsor-create', '/sponsors', id('sponsor-create-open')],
  ['sponsors-filters', '/sponsors', id('filters-open')],
  ['sponsor-create-old', '/sponsorships?tab=people', id('sponsor-create-open')],
  ['spn-need', '/sponsorships?tab=needs', id('spn-need-new')],
  ['spn-sponsorship', '/sponsorships?tab=sponsorships', id('spn-sponsorship-new')],
  ['spn-payment', '/sponsorships?tab=payments', id('spn-payment-new')],
  ['spn-duration', '/beneficiaries/settings/periods', id('spn-duration-new')],
];
// The shared centred windows, and any window a page builds for itself.
const CENTRED = '.ams-dialog, .ams-confirm-dialog, .ams-reason-dialog, .ams-wizard, [role="dialog"][aria-modal="true"]:not([data-testid="drawer-window"])';

const browser = await launch();
async function walk(device, viewport) {
  const { page } = await login(browser, 'Admin', { viewport });
  for (const [name, url, opener] of WINDOWS) {
    try {
      await visit(page, url);
      const button = page.locator(opener).first();
      await button.waitFor({ timeout: 10000 });
      await ((await button.evaluate((e) => e.tagName)) === 'AMS-BUTTON' ? button.locator('button') : button).click();
      const win = page.locator(id('drawer-window')).last();
      await win.waitFor({ timeout: 8000 });
      await page.waitForTimeout(500);
      const box = await win.boundingBox();
      const seen = await page.evaluate((sel) => ({ centred: document.querySelectorAll(sel).length, wide: document.documentElement.scrollWidth - innerWidth }), CENTRED);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${device}.png` });
      const inside = box.x >= 0 && box.x + box.width <= viewport.width + 1 && box.y >= 0 && box.y + box.height <= viewport.height + 1;
      const place = device === 'phone' ? box.width >= viewport.width - 24 && box.y + box.height >= viewport.height - 16 : box.x <= 24;
      const spill = await win.evaluate((w) => [...w.querySelectorAll('.ams-drawer__body')].some((b) => b.scrollWidth > b.clientWidth + 1));
      proof.check(`${name} (${device}): a side window inside the screen`, !seen.centred && inside && place && seen.wide <= 0 && !spill, JSON.stringify({ ...seen, box, spill }));
      // the first Escape may close an open search list, or ask «تجاهل التغييرات؟» when a field is already filled in
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const discard = win.getByRole('button', { name: 'تجاهل', exact: true });
      if (await discard.count()) await discard.click();
      else if (await win.count()) await page.keyboard.press('Escape');
      await win.waitFor({ state: 'detached', timeout: 5000 });
    } catch (e) {
      const centred = await page.locator(CENTRED).count().catch(() => '?');
      proof.check(`${name} (${device}): opens and closes`, false, `centred windows: ${centred}; ${String(e).split('\n')[0]}`);
    }
  }
}

/** A sponsor beside their list: the window at the side with its own address, its page, and the focus back on the row. */
async function sponsorWindow() {
  const { page } = await login(browser, 'Admin', { viewport: { width: 1440, height: 900 } });
  const win = page.locator(id('drawer-window'));
  const row = page.locator(`${id('sponsors-table')} tbody tr[data-row-id]`).first();
  const at = () => new URL(page.url());
  try {
    await visit(page, '/sponsors');
    await row.waitFor({ timeout: 10000 });
    const sponsor = await row.getAttribute('data-row-id');
    await row.click();
    await win.locator(id('sponsor-window')).waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
    const box = await win.boundingBox();
    proof.check('a sponsor row opens the window at the side, with ?open=', box.x <= 24 && at().pathname === '/sponsors' && at().searchParams.get('open') === sponsor, JSON.stringify({ box, url: page.url() }));
    await page.keyboard.press('Escape');
    await win.waitFor({ state: 'detached', timeout: 5000 });
    const focused = await page.evaluate(() => document.activeElement?.closest('[data-row-id]')?.getAttribute('data-row-id') ?? null);
    proof.check('Escape closes it, and the focus is on the row again', !at().searchParams.has('open') && focused === sponsor, JSON.stringify({ focused, url: page.url() }));
    await row.click();
    await win.locator(id('drawer-page-link')).click();
    await page.waitForURL((u) => u.pathname === `/sponsors/${sponsor}`, { timeout: 10000 });
    await win.waitFor({ state: 'detached', timeout: 5000 });
    proof.check('«فتح كصفحة» opens the page of the sponsor', at().pathname === `/sponsors/${sponsor}` && (await win.count()) === 0, page.url());
  } catch (e) {
    proof.check('a sponsor beside their list', false, String(e).split('\n')[0]);
  }
}

/** A picture of the family: which one it is, the next and the previous by button and by arrow, its size, and the focus back. */
async function pictureWindow() {
  const { page } = await login(browser, 'Admin', { viewport: { width: 1440, height: 900 } });
  const win = page.locator(id('drawer-window'));
  const picture = page.locator(PICTURE).first();
  const shown = async () => ({ title: (await win.locator('h2').innerText()).trim(), count: (await win.locator(id('att-picture-count')).innerText()).trim() });
  try {
    await visit(page, `${f}/records`);
    await picture.waitFor({ timeout: 10000 });
    const titles = (await page.locator(`${id('att-images')} .att__cap b`).allInnerTexts()).map((t) => t.trim());
    const is = (s, n) => s.title === titles[n - 1] && s.count === `${n} / ${titles.length}`;
    await picture.click();
    await win.locator('.att-picture img').waitFor({ timeout: 8000 });
    const seen = [await shown()];
    for (const go of [
      () => win.getByRole('button', { name: 'التالي', exact: true }).click(),
      () => win.getByRole('button', { name: 'السابق', exact: true }).click(),
      () => page.keyboard.press('ArrowLeft'),
      () => page.keyboard.press('ArrowRight'),
    ]) {
      await go();
      await page.waitForTimeout(200);
      seen.push(await shown());
    }
    proof.check('a picture says its title and its count; next and previous work by button and by arrow', titles.length >= 2 && [1, 2, 1, 2, 1].every((n, i) => is(seen[i], n)), JSON.stringify({ titles, seen }));
    const before = (await win.boundingBox()).width;
    await win.locator(id('drawer-grip')).focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
    const after = (await win.boundingBox()).width;
    proof.check('the arrows on its edge change its size, not the picture', after > before && is(await shown(), 1), JSON.stringify({ before, after }));
    await page.keyboard.press('Escape');
    await win.waitFor({ state: 'detached', timeout: 5000 });
    proof.check('Escape closes the picture, and the focus is on it again', await picture.evaluate((e) => document.activeElement === e));
  } catch (e) {
    proof.check('a picture of the family', false, String(e).split('\n')[0]);
  }
}
await Promise.all([sponsorWindow(), pictureWindow(), walk('desk', { width: 1440, height: 900 }), walk('phone', { width: 390, height: 844 })]);
await browser.close();
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `brd: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
