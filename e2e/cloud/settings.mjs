// «الإعدادات» live proof (#67). As Admin and the storekeeper through the real /login, on a desktop and a phone: the sections
// are the ones the role holds and each has its address; the printed header follows what is typed and has no logo; an
// unsaved card asks before it is left; a refused save shows the server's words (the refusal is answered here, nothing is
// sent); a real save says «تم الحفظ» and the old value is put back in a `finally`; the change log pages, filters, says when
// it is empty and opens a row in the side window; «إعدادات الوحدات» links only where the role may go.
//   node e2e/cloud/settings.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_PAGES, MODULE_SETTINGS_PAGES, pageAllowed, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { latinWords, launch, log, login, plainText, Proof, tokenClaims, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('settings');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const id = (t) => `[data-testid="${t}"]`;
const SETTINGS = IA_PAGES.find((p) => p.id === 'settings');
const LETTERHEAD = '**/api/organization/letterhead';
const PHONE = { viewport: { width: 390, height: 844 } };
const at = (page) => new URL(page.url()).search;
const words = async (locator) => plainText(await locator.innerText()).trim();
/** The leave question; on a phone it is the same dialog. */
const question = (page) => page.getByRole('dialog', { name: 'تغييرات لم تُحفظ' });

/** Buttons, fields, tick boxes' labels and links of the section (or of `root`) lower than 44px. */
const low = (page, root) =>
  page.$$eval(`${root} button, ${root} a, ${root} select, ${root} input:not([type=checkbox]), ${root} label:has(input)`, (els) =>
    els
      .filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 43.5)
      .map((e) => `${e.tagName} «${(e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 20)}» ${Math.round(e.getBoundingClientRect().height)}px`),
  );

async function look(s, name, phone, root = '.hub') {
  const latin = await latinWords(s.page, root);
  proof.check(`${name}: Arabic only`, latin.length === 0, latin.join(', '));
  await proof.axe(s, name);
  if (phone) {
    const small = await low(s.page, root);
    proof.check(`${name}: targets are at least 44px`, small.length === 0, small.join(', '));
    const over = await s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    proof.check(`${name}: no sideways scroll`, over <= 0, `${over}px`);
  }
  if (shots) await s.page.screenshot({ path: `${shots}/${name.replace(/\W+/g, '-')}.png` });
  await proof.step(s, name);
}

async function sections(s, name, phone) {
  const { page } = s;
  const { permissions } = await tokenClaims(page);
  const has = (p) => permissions.includes(p);
  const want = SETTINGS.tabs.filter((t) => tabAllowed(t, has));
  await visit(page, '/settings');
  const got = await page.$$eval(`${id('section-list')} [data-section]`, (els) => els.map((e) => e.getAttribute('data-section')));
  proof.check(`${name}: exactly its own sections`, eq(got, want.map((t) => t.id)), got.join(' '));
  for (const t of want) {
    await visit(page, `/settings?s=${t.id}`);
    proof.check(`${name}: the address opens «${t.label}»`, (await words(page.locator(`${id('section-list')} [aria-current="page"]`))) === t.label);
    await look(s, `${name} ${t.id}`, phone);
  }
  await visit(page, '/settings?s=modules');
  const links = await page.$$eval(`${id('module-settings')} [data-module]`, (els) => els.map((e) => [e.getAttribute('data-module'), e.getAttribute('href')]));
  const open = MODULE_SETTINGS_PAGES.filter((m) => pageAllowed(IA_PAGES.find((p) => p.id === m), has));
  proof.check(`${name}: links only to the settings it may open`, eq(links.map(([m]) => m), open), links.map(([m]) => m).join(' '));
  for (const [m, href] of links) {
    await visit(page, href);
    proof.check(`${name}: ${m} opens`, new URL(page.url()).pathname.startsWith(href), page.url());
    await proof.step(s, `${name} ${m}`);
  }
}

async function association(s, name) {
  const { page } = s;
  const phone = page.getByLabel('الهاتف', { exact: true });
  const save = page.locator(`${id('settings-save')} button`);
  await visit(page, '/settings?s=letterhead');
  await phone.waitFor();
  proof.check(`${name}: no logo and no upload`, (await page.locator('.hub__panel img, .hub__panel input[type="file"]').count()) === 0);
  proof.check(`${name}: one save button`, (await page.locator(id('settings-save')).count()) === 1);

  const old = await phone.inputValue();
  const typed = old === '0860000067' ? '0860000068' : '0860000067';
  await phone.fill(typed);
  proof.check(`${name}: the printed header follows what is typed`, (await words(page.locator(id('letterhead-contact')))).includes(typed));

  await page.locator('[data-section="audit"]').click();
  await question(page).waitFor();
  proof.check(`${name}: leaving asks first`, at(page) === '?s=letterhead', at(page));
  await page.getByRole('button', { name: 'متابعة التعديل', exact: true }).click();
  proof.check(`${name}: staying keeps what was typed`, (await phone.inputValue()) === typed);

  // A refusal, answered here: the request never reaches the server.
  const said = 'رقم الهاتف غير مقبول.';
  await page.route(LETTERHEAD, (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, contentType: 'application/problem+json', body: JSON.stringify({ title: 'Validation.General', status: 400, detail: 'x', errors: { Phone: [said] } }) })
      : route.fallback(),
  );
  await save.click();
  const alert = page.locator('.hub__panel').getByRole('alert');
  await alert.waitFor();
  proof.check(`${name}: a refused save shows the server's words`, (await words(alert)) === said, await words(alert));
  proof.check(`${name}: and keeps what was typed`, (await phone.inputValue()) === typed);
  await page.unroute(LETTERHEAD);

  const done = page.locator(id('settings-saved'));
  const saved = async (value) => {
    await phone.fill(value);
    const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/organization/letterhead')), save.click()]);
    return res.ok();
  };
  try {
    const ok = await saved(typed);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent.trim() === 'تم الحفظ', id('settings-saved'), { timeout: 5000 });
    proof.check(`${name}: a save says «تم الحفظ»`, ok);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent.trim() === '', id('settings-saved'), { timeout: 8000 });
    proof.check(`${name}: and it goes away by itself`, (await done.innerText()) === '');
  } finally {
    // The association's own phone goes back whatever happened above.
    await visit(page, '/settings?s=letterhead');
    await phone.waitFor();
    if ((await phone.inputValue()) !== old) await saved(old);
    await visit(page, '/settings?s=letterhead');
    await phone.waitFor();
    proof.check(`${name}: the old phone is back`, (await phone.inputValue()) === old);
  }
  await proof.step(s, `${name} the association card`);
}

async function password(s, name) {
  const { page } = s;
  await visit(page, '/settings?s=password-policy');
  const length = page.getByLabel('أقل عدد حروف', { exact: true });
  await length.waitFor();
  const old = await length.inputValue();
  await length.fill('3');
  await page.locator(`${id('settings-save')} button`).click();
  const said = await words(page.locator('.hub__panel').getByRole('alert'));
  proof.check(`${name}: a length out of range is said and not sent`, said.includes('من 6 إلى 128'), said);
  await page.locator('[data-section="audit"]').click();
  await question(page).waitFor();
  await page.getByRole('button', { name: 'تجاهل التغييرات', exact: true }).click();
  await page.waitForURL(/s=audit/);
  await visit(page, '/settings?s=password-policy');
  await length.waitFor();
  proof.check(`${name}: leaving saved nothing`, (await length.inputValue()) === old);
  await proof.step(s, `${name} the password card`);
}

async function changeLog(s, name, phone) {
  const { page } = s;
  const rows = page.locator(`${id('audit-table')} [data-row-id]`);
  await visit(page, '/settings?s=audit');
  await rows.first().waitFor();
  const next = page.locator('.ams-pager').getByRole('button', { name: '2', exact: true });
  if (await next.count()) {
    const first = await rows.first().getAttribute('data-row-id');
    await next.click();
    await page.waitForLoadState('networkidle');
    proof.check(`${name}: the page is in the address`, new URL(page.url()).searchParams.get('page') === '2' && (await rows.first().getAttribute('data-row-id')) !== first, page.url());
  }
  await rows.first().click();
  const change = page.locator(id('audit-change'));
  await change.getByRole('dialog').waitFor();
  await look(s, `${name} one change`, phone, id('audit-change'));
  await page.keyboard.press('Escape');
  await change.waitFor({ state: 'detached' });

  // Two days long before the app: nothing can match.
  await page.locator(`${id('audit-filters')} button`).click();
  const win = page.locator(id('audit-filter-window'));
  await win.getByRole('dialog').waitFor();
  await look(s, `${name} the filters`, phone, id('audit-filter-window'));
  await win.getByLabel('من', { exact: true }).fill('01/01/2001');
  await win.getByLabel('إلى', { exact: true }).fill('02/01/2001');
  await win.getByLabel('إلى', { exact: true }).blur();
  await win.getByRole('button', { name: 'عرض التغييرات', exact: true }).click();
  await page.getByText('لا تغييرات بهذه الشروط.').waitFor();
  proof.check(`${name}: nothing found is said`, (await rows.count()) === 0);
  await page.locator(`${id('audit-filters-clear')} button`).click();
  await rows.first().waitFor();
  proof.check(`${name}: «مسح التصفية» brings the log back`, (await rows.count()) > 0);
  await proof.step(s, `${name} the change log`);
}

const browser = await launch();
try {
  for (const phone of [false, true]) {
    for (const role of ['Admin', 'Storekeeper']) {
      const name = `${role}${phone ? ' (phone)' : ''}`;
      const s = await login(browser, role, phone ? PHONE : {});
      await sections(s, name, phone);
      if (role === 'Admin') {
        await association(s, name);
        await password(s, name);
        await changeLog(s, name, phone);
      } else {
        await visit(s.page, '/settings?s=audit');
        proof.check(`${name}: a section it does not hold does not open`, (await s.page.locator(id('audit-table')).count()) === 0, at(s.page));
        await proof.step(s, `${name} a closed section`);
      }
      await s.context.close();
    }
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log("settings: the association's phone was changed and put back; nothing else was saved");
  proof.finish();
}
