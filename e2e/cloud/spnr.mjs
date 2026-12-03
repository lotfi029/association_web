// SPN-R web: a sponsor as a recipient. As Admin: the sponsor page's «احتياجات له» tab creates a need through the
// floating form, the tab lists it, and the needs list shows «كفيل: …». No failed call, no GUID, no Latin.
// Usage: node e2e/cloud/spnr.mjs <donor supplier id>
import { launch, login, log, visit, visibleGuids, latinWords, ROLES } from './login.mjs';
if (process.env.AMS_ADMIN_USER) ROLES.Admin = process.env.AMS_ADMIN_USER;

const supplierId = process.argv[2];
if (!supplierId) { console.error('usage: spnr.mjs <donor supplier id>'); process.exit(2); }
const shots = process.env.SHOTS;
const browser = await launch();
const s = await login(browser, 'Admin');
const errors = [];
s.page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
s.page.on('pageerror', (e) => errors.push(String(e)));
let bad = 0;
const check = async (where, from) => {
  const failed = s.net.slice(from).filter((r) => r.status >= 400);
  const latin = await latinWords(s.page); const guids = await visibleGuids(s.page);
  const ok = !failed.length && !errors.length && !latin.length && !guids.length;
  if (!ok) bad++;
  log(`${ok ? 'PASS' : 'FAIL'} ${where} failed=${JSON.stringify(failed)} console=${JSON.stringify(errors.slice(0, 3))} latin=${latin} guids=${guids.length}`);
  errors.length = 0;
};

const title = `KPROOF-احتياج لكفيل ${Date.now().toString(36)}`;
let from = s.net.length;
await visit(s.page, `/sponsors/${supplierId}/needs`);
await check('sponsor needs tab', from);
if (shots) await s.page.screenshot({ path: `${shots}/tab-before.png`, fullPage: true });

from = s.net.length;
await s.page.getByTestId('sponsor-need-new').locator('button').first().click().catch(async () => s.page.getByTestId('sponsor-need-new').click());
const dlg = s.page.getByTestId('spn-need-form');
await dlg.waitFor();
await dlg.getByLabel('عنوان الاحتياج').fill(title);
await dlg.getByLabel('المبلغ (جنيه)').fill('150');
if (shots) await s.page.screenshot({ path: `${shots}/form.png`, fullPage: true });
await check('need form', from);
from = s.net.length;
await dlg.getByRole('button', { name: 'حفظ' }).click();
await s.page.waitForLoadState('networkidle'); await s.page.waitForTimeout(800);
const post = s.net.slice(from).find((r) => r.method === 'POST' && /\/api\/spn\/sponsors\/.+\/needs/.test(r.path));
log(`${post && post.status < 300 ? 'PASS' : 'FAIL'} create POST ${JSON.stringify(post)}`); if (!post || post.status >= 300) bad++;
await check('after save (need window)', from);
if (shots) await s.page.screenshot({ path: `${shots}/after-save.png`, fullPage: true });
await s.page.keyboard.press('Escape');

from = s.net.length;
await visit(s.page, `/sponsors/${supplierId}/needs`);
const inTab = await s.page.getByTestId('sponsor-needs').getByText(title).count();
log(`${inTab ? 'PASS' : 'FAIL'} listed in tab`); if (!inTab) bad++;
await check('tab after', from);

from = s.net.length;
await visit(s.page, `/sponsorships?tab=needs&supplierId=${supplierId}`);
const body = await s.page.locator('main').innerText();
const sponsorLabel = /كفيل:/.test(body) && body.includes(title);
log(`${sponsorLabel ? 'PASS' : 'FAIL'} needs list shows «كفيل: …»`); if (!sponsorLabel) bad++;
await check('needs list filtered', from);
if (shots) await s.page.screenshot({ path: `${shots}/needs-list.png`, fullPage: true });

await browser.close();
log(bad ? `${bad} FAIL` : 'ALL PASS');
process.exit(bad ? 1 : 0);
