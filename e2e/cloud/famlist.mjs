// BRD live proof: «الأسر» (the families list) and the four-page menu. As Admin through the real /login, desktop and phone:
// the menu, the old addresses, the search (name, phone), each ready list = the API's own answer, the two new columns, the
// family beside the list, its file and the way back. Three families are changed for the run and put back at the end.
//   node e2e/cloud/famlist.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { lib } from './chain.mjs';
import { launch, log, login, Proof, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('famlist');
const id = (t) => `[data-testid="${t}"]`;
const PHONE = '01099745521';
const picked = lib.sql(`select "Id" || '|' || "FamilyNumber" || '|' || "Status" || '|' || coalesce("Phone",'') from ben."Families" where "Status"=1 and "MergedIntoId" is null order by "FamilyNumber" limit 3`)
  .split('\n').filter(Boolean).map((l) => { const [key, number, status, phone] = l.split('|'); return { key, number, status, phone }; });
const [waiting, stopped, called] = picked;
const put = () => { for (const f of picked) lib.sql(`update ben."Families" set "Status"=${f.status}, "Phone"=${f.phone ? `'${f.phone}'` : 'null'} where "Id"='${f.key}'`); };
lib.sql(`update ben."Families" set "Status"=2 where "Id"='${waiting.key}'`);
lib.sql(`update ben."Families" set "Status"=3 where "Id"='${stopped.key}'`);
lib.sql(`update ben."Families" set "Phone"='${PHONE.slice(0, 4)} ${PHONE.slice(4)}' where "Id"='${called.key}'`);

const browser = await launch();
const step = async (name, run) => {
  try {
    const got = await run();
    proof.check(name, got === true, JSON.stringify(got));
  } catch (e) {
    proof.check(name, false, String(e).split('\n')[0]);
  }
};
async function walk(device, viewport) {
  const { page } = await login(browser, 'Admin', { viewport });
  const at = (text) => `${text} (${device})`;
  const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${name}-${device}.png` }) : null);
  // the list settles 250 ms after a change, then one answer
  const answer = (press) => Promise.all([page.waitForResponse((r) => /\/api\/families\?/.test(r.url()) && r.ok(), { timeout: 15000 }), press()]).then(async ([r]) => { await page.waitForTimeout(400); return r; });
  const table = page.locator(id('families-table'));
  const names = () => page.locator(`${id('families-table')} [data-testid^="family-open-"]`).evaluateAll((els) => els.map((e) => e.dataset.testid.slice(12)));
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  await visit(page, '/beneficiaries');
  await table.waitFor();
  await step(at('the page fits and has no error'), async () => (await wide()) <= 0 && !(await page.locator(id('families-error')).count()));
  await shot('list');
  if (device === 'desk') {
    await step(at('the menu has the four pages'), async () => {
      const got = await page.locator('[data-nav-id]').evaluateAll((els) => els.map((e) => e.dataset.navId).filter((x) => /^(bens|bneeds|bwait|spons|spn|bset)$/.test(x)));
      return got.join() === 'bens,bneeds,spn,bset' || got;
    });
  }
  for (const [key, param] of [['followUp', 'followUp=true'], ['waiting', 'onWaitingList=true'], ['suspended', 'status=Suspended'], ['all', '']]) {
    await step(at(`«${key}» asks for its own list, and its count is the total`), async () => {
      const r = await answer(() => page.locator(id(`ready-${key}`)).click());
      const total = Number(r.headers()['x-total-count']);
      const count = Number(await page.locator(`${id(`ready-${key}`)} .ams-list__n`).innerText());
      const pressed = await page.locator(id(`ready-${key}`)).getAttribute('aria-pressed');
      const shown = await names();
      const mine = key === 'waiting' ? shown.includes(waiting.number) || total > shown.length : key === 'suspended' ? shown.includes(stopped.number) || total > shown.length : true;
      return (r.url().includes(param) && total === count && pressed === 'true' && mine && r.url().includes('withNow=true')) || { url: r.url(), total, count, pressed, shown };
    });
    await shot(`ready-${key}`);
  }
  await step(at('a filter narrows the ready lists too, and clears'), async () => {
    const all = Number(await page.locator(`${id('ready-all')} .ams-list__n`).innerText());
    await page.locator(id('filters-open')).click();
    await answer(() => page.locator(id('filter-no-address')).check());
    const win = page.locator(id('drawer-window'));
    const spill = await win.evaluate((x) => [...x.querySelectorAll('.ams-drawer__body')].some((b) => b.scrollWidth > b.clientWidth + 1));
    await shot('filters');
    const some = Number(await page.locator(`${id('ready-all')} .ams-list__n`).innerText());
    const badge = await page.locator(`${id('filters-open')} .ams-list__n`).innerText();
    await answer(() => page.locator(id('filters-clear')).click());
    const back = Number(await page.locator(`${id('ready-all')} .ams-list__n`).innerText());
    const button = await page.locator(id('dialog-cancel')).innerText();
    await page.locator(id('dialog-cancel')).locator('button').click();
    await win.waitFor({ state: 'detached', timeout: 5000 });
    if (!button.includes(`(${all})`)) return button;
    return (some <= all && badge === '1' && back === all && !spill) || { all, some, badge, back, spill };
  });
  await step(at('a phone finds its family'), async () => {
    await answer(() => page.locator(id('families-search')).fill(PHONE));
    const got = await names();
    return got.join() === called.number || got;
  });
  await step(at('a row opens the family beside the list, never the file'), async () => {
    await page.locator(id(`family-open-${called.number}`)).click();
    const win = page.locator(id('drawer-window'));
    await win.waitFor();
    await page.locator(id('family-quick-view')).locator('dl').waitFor();
    await page.waitForTimeout(400);
    await shot('quick');
    const u = new URL(page.url());
    const spill = await win.evaluate((w) => [...w.querySelectorAll('.ams-drawer__body')].some((b) => b.scrollWidth > b.clientWidth + 1));
    return (u.pathname === '/beneficiaries' && u.searchParams.get('open') === called.key && !spill) || { url: page.url(), spill };
  });
  await step(at('the full-page icon opens the file, and «الأسر» comes back to the same search'), async () => {
    await page.locator(id('drawer-page-link')).click();
    await page.waitForURL(`**/beneficiaries/${called.key}**`);
    await page.locator(id('profile-back')).click();
    await table.waitFor();
    const typed = await page.locator(id('families-search')).inputValue();
    return (typed === PHONE && !(await page.locator(id('drawer-window')).count())) || { typed, url: page.url() };
  });
  await step(at('no such family: the page says what to do'), async () => {
    await answer(() => page.locator(id('families-search')).fill('لا يوجد هذا الاسم أبدا'));
    const text = await page.locator(id('families-none')).innerText();
    await shot('none');
    return text.includes('أضفها كأسرة جديدة') || text;
  });
  await answer(() => page.locator(id('families-search')).fill(''));
  await step(at('a link to one family opens it beside the list, on any page of it'), async () => {
    await visit(page, `/beneficiaries?open=${stopped.key}`);
    await page.locator(id('family-quick-view')).locator('dl').waitFor();
    const text = await page.locator(id('family-wait')).first().innerText();
    return text.includes('موقوفة') || text;
  });
  for (const [old, now] of [['/beneficiaries/waiting', '/beneficiaries?f.onWaitingList=yes'], ['/families?tab=waiting', '/beneficiaries?f.onWaitingList=yes'], ['/sponsors', '/sponsorships?tab=people']]) {
    await step(at(`${old} lands on ${now}`), async () => {
      await visit(page, old);
      await page.locator(old === '/sponsors' ? id('sponsors-kpis') : id('ready-waiting')).waitFor();
      const u = new URL(page.url());
      return (u.pathname + u.search === now && (await wide()) <= 0) || page.url();
    });
  }
  await shot('sponsors');
}
try {
  await Promise.all([walk('desk', { width: 1440, height: 900 }), walk('phone', { width: 390, height: 844 })]);
} finally {
  put();
  await browser.close();
}
log(proof.failures.length ? `FAILED (${proof.failures.length})\n${proof.failures.join('\n')}` : `famlist: all checks passed (${proof.rows.length} rows)`);
process.exit(proof.failures.length ? 1 : 0);
