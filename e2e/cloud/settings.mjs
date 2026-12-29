// «الإعدادات» live proof (#67). As Admin and the storekeeper through the real /login, on a desktop and a phone: it is in the
// menu only for who holds a section, the storekeeper not; the sections are the ones the role holds and each has its address; the printed header follows what is typed and has no logo; an
// unsaved card asks before it is left; a refused save shows the server's words (the refusal is answered here, nothing is
// sent); a real save says «تم الحفظ» and the old value is put back in a `finally`; the two lines of «نص صفحة الدخول» (#80)
// save by their own button, show on /login to a visitor and go back too; the change log pages, filters, says when it is empty and opens a row in the side window; «إعدادات الوحدات» links to every module.
//   node e2e/cloud/settings.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { IA_PAGES, MODULE_SETTINGS_PAGES, pageAllowed, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { closeSideList, latinWords, launch, log, login, openSideList, plainText, Proof, readUntil, tokenClaims, visit, WEB_URL } from './login.mjs';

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
  const folded = await openSideList(page);
  const got = await page.$$eval(`${id('section-list')} [data-section]`, (els) => els.map((e) => e.getAttribute('data-section')));
  // Behind its button the list is not on the pages looked at below, so it is looked at here.
  if (folded) await look(s, `${name} the list`, phone);
  proof.check(`${name}: exactly its own sections`, eq(got, want.map((t) => t.id)), got.join(' '));
  for (const t of want) {
    await visit(page, `/settings?s=${t.id}`);
    const opened = await openSideList(page);
    proof.check(`${name}: the address opens «${t.label}»`, (await words(page.locator(`${id('section-list')} [aria-current="page"]`))) === t.label);
    if (opened) await closeSideList(page);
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
  const save = page.locator(id('settings-save')).filter({ hasText: 'حفظ البيانات' }).locator('button');
  await visit(page, '/settings?s=letterhead');
  await phone.waitFor();
  proof.check(`${name}: no logo and no upload`, (await page.locator('.hub__panel img, .hub__panel input[type="file"]').count()) === 0);
  proof.check(`${name}: one save button for each card`, (await page.locator(id('settings-save')).count()) === 2);

  const old = await phone.inputValue();
  const typed = old === '0860000067' ? '0860000068' : '0860000067';
  await phone.fill(typed);
  await proof.until(`${name}: the printed header follows what is typed`, async () => (await words(page.locator(id('letterhead-contact')))).includes(typed));

  await openSideList(page);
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

  // The details' card is the first of the two.
  const done = page.locator(id('settings-saved')).first();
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

/** «نص صفحة الدخول»: written here, read on /login by someone who has not signed in. */
async function signInText(browser, s, name, phone) {
  const { page } = s;
  const card = page.locator(id('sign-in-text'));
  const lines = [card.getByLabel('السطر الأول', { exact: true }), card.getByLabel('السطر الثاني', { exact: true })];
  const save = card.locator(`${id('settings-save')} button`);
  const open = async () => {
    await visit(page, '/settings?s=letterhead');
    await lines[0].waitFor();
  };
  const values = () => Promise.all(lines.map((l) => l.inputValue()));
  const write = async (texts) => {
    for (const [i, line] of lines.entries()) await line.fill(texts[i]);
    const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().endsWith('/api/organization/sign-in-text')), save.click()]);
    return res.ok();
  };
  await open();
  const old = await values();
  const typed = [`KPROOF سطر عن الجمعية ${Date.now()}`, ''];
  try {
    await lines[0].fill('س'.repeat(151));
    await save.click();
    await proof.until(`${name}: a line that is too long is said with its field`, async () => (await words(card)).includes('150 حرفًا على الأكثر'));
    await openSideList(page);
    await page.locator('[data-section="audit"]').click();
    await question(page).waitFor();
    await page.getByRole('button', { name: 'متابعة التعديل', exact: true }).click();
    proof.check(`${name}: leaving the unsaved text asks first`, at(page) === '?s=letterhead', at(page));

    const ok = await write(typed);
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent.trim() === 'تم الحفظ', `${id('sign-in-text')} ${id('settings-saved')}`, { timeout: 5000 });
    proof.check(`${name}: the text saves by its own button`, ok);

    const visitor = await browser.newContext({ locale: 'ar-EG', ...(phone ? PHONE : {}) });
    try {
      const door = await visitor.newPage();
      await door.goto(`${WEB_URL}/login`);
      // In the panel on a desktop, under the form on a phone: one of the two shows.
      const line = door.getByText(typed[0], { exact: true }).filter({ visible: true });
      await line.waitFor();
      proof.check(`${name}: /login shows the saved line without signing in`, (await line.count()) === 1);
      if (old[1]) proof.check(`${name}: and not the line that was emptied`, (await door.getByText(old[1], { exact: true }).count()) === 0);
    } finally {
      await visitor.close();
    }
  } finally {
    // The association's own words go back whatever happened above.
    await open();
    if (!eq(await values(), old)) await write(old);
    await open();
    proof.check(`${name}: the old text is back`, eq(await values(), old));
  }
  await proof.step(s, `${name} the sign-in text`);
}

async function password(s, name) {
  const { page } = s;
  await visit(page, '/settings?s=password-policy');
  const length = page.getByLabel('أقل عدد حروف', { exact: true });
  await length.waitFor();
  const old = await length.inputValue();
  await length.fill('3');
  await page.locator(`${id('settings-save')} button`).click();
  const said = await readUntil(async () => plainText((await page.locator('.hub__panel').getByRole('alert').allInnerTexts()).join(' ')).trim());
  proof.check(`${name}: a length out of range is said and not sent`, said.includes('من 6 إلى 128'), said);
  await openSideList(page);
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
    await proof.until(`${name}: the page is in the address`, async () => new URL(page.url()).searchParams.get('page') === '2' && (await rows.count()) > 0 && (await rows.first().getAttribute('data-row-id')) !== first, () => page.url());
  }
  await rows.first().click();
  const change = page.locator(id('audit-change'));
  await change.getByRole('dialog').waitFor();
  await look(s, `${name} one change`, phone, id('audit-change'));
  await page.keyboard.press('Escape');
  await change.waitFor({ state: 'detached' });

  // Two days long before the app: nothing can match.
  await page.locator(id('filters-open')).click();
  const win = page.locator(id('audit-filter-window'));
  await win.getByRole('dialog').waitFor();
  await look(s, `${name} the filters`, phone, id('audit-filter-window'));
  await win.getByLabel('من', { exact: true }).fill('01/01/2001');
  await win.getByLabel('إلى', { exact: true }).fill('02/01/2001');
  await win.getByLabel('إلى', { exact: true }).blur();
  await win.getByRole('button', { name: 'عرض التغييرات', exact: true }).click();
  await page.getByText('لا تغييرات بهذه الشروط.').waitFor();
  await proof.until(`${name}: nothing found is said`, async () => (await rows.count()) === 0);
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
      if (role === 'Admin') {
        await sections(s, name, phone);
        await association(s, name);
        await signInText(browser, s, name, phone);
        await password(s, name);
        await changeLog(s, name, phone);
      } else {
        proof.check(`${name}: «الإعدادات» is not in the menu`, (await s.page.locator('[data-nav-id="settings"]').count()) === 0);
        for (const t of ['audit', 'modules']) {
          await visit(s.page, `/settings?s=${t}`);
          proof.check(`${name}: the address of «${t}» does not open it`, (await s.page.locator(`${id('section-list')}, ${id('audit-table')}, ${id('module-settings')}`).count()) === 0, s.page.url());
        }
        await proof.step(s, `${name} no settings`);
      }
      await s.context.close();
    }
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log("settings: the association's phone and sign-in text were changed and put back; nothing else was saved");
  proof.finish();
}
