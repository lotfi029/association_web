// KOC (other costs on a production request): the «تكاليف أخرى» section and window, live.
//   AMS_TEST_PASSWORD=… AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/cloud/koc-check.mjs <requestId> [shotsDir]
import { launch, login, log, latinWords, visibleGuids, visit } from './login.mjs';

const [requestId, shots] = process.argv.slice(2);
if (!requestId) throw new Error('usage: koc-check.mjs <requestId> [shotsDir]');
const findings = [];
const browser = await launch();
try {
  for (const role of ['Admin', 'KitchenManager', 'Cook']) {
    const { page, net } = await login(browser, role);
    await visit(page, `/kitchen/requests/${requestId}`);
    await page.locator('#tab-kreq-history').click();
    const table = page.getByTestId('other-costs-table');
    await table.waitFor({ timeout: 20000 });
    const rowsBefore = await table.locator('tbody tr').count();
    const add = page.getByTestId('other-cost-add');
    if (role === 'Cook') {
      if (await add.count()) findings.push('Cook sees the add button');
      const text = await table.innerText();
      if (/ج\.م|EGP/.test(text)) findings.push('Cook sees money');
    } else {
      await add.click();
      const form = page.getByRole('dialog');
      await form.getByLabel('اسم التكلفة').fill(`عمالة تعبئة ${role === 'Admin' ? 'المدير' : 'المطبخ'}`);
      await form.getByLabel('المبلغ للوحدة').fill('50');
      await form.getByLabel('الكمية').fill('3');
      const total = await page.getByTestId('other-cost-live-total').innerText();
      if (!/150/.test(total)) findings.push(`${role}: live total «${total}»`);
      if (shots) await page.screenshot({ path: `${shots}/koc-form-${role}.png` });
      await form.getByTestId('dialog-save').click();
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid="other-costs-table"] tbody tr').length > n, rowsBefore, { timeout: 20000 });
      await page.waitForTimeout(1500);
      const other = await page.getByTestId('cost-other-total').innerText();
      log(`${role}: other costs on the sheet = ${other}`);
    }
    if (shots) await page.screenshot({ path: `${shots}/koc-${role}.png`, fullPage: true });
    findings.push(...net.filter((c) => c.status >= 400 && c.path !== '/api/auth/refresh').map((c) => `${role}: ${c.method} ${c.path} -> ${c.status}`));
    findings.push(...(await visibleGuids(page)).map((g) => `${role}: guid ${g}`));
    findings.push(...(await latinWords(page, 'main')).map((w) => `${role}: latin «${w}»`));
    log(`${role}: ${rowsBefore} cost row(s) before`);
  }
} finally {
  await browser.close();
}
for (const f of findings) log(`FINDING ${f}`);
log(findings.length ? `${findings.length} finding(s)` : 'koc-check: ok');
process.exit(findings.length ? 1 : 0);
