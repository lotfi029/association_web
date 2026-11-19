// Linux cloud container only. PHONE: screenshots of the HR pages with data open (a picked employee's permissions, a
// role's detail, the departments) at a phone width. Read-only.  node e2e/cloud/phone-hr.mjs <dir> [width]
import { mkdirSync } from 'node:fs';
import { launch, log, login, visit } from './login.mjs';

const DIR = process.argv[2] ?? 'phone-hr';
const W = Number(process.argv[3] ?? 390);
mkdirSync(DIR, { recursive: true });
const browser = await launch();
try {
  const { page } = await login(browser, 'Admin', { viewport: { width: W, height: 844 } });
  await visit(page, '/employees?tab=permissions');
  const sel = page.locator('select').filter({ hasText: 'اختر موظفًا' }).first();
  const values = await sel.locator('option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean));
  if (values.length) await sel.selectOption(values[1] ?? values[0]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${DIR}/${W}-permissions.png`, fullPage: true });
  await visit(page, '/departments');
  await page.screenshot({ path: `${DIR}/${W}-departments.png`, fullPage: true });
  await visit(page, '/roles');
  await page.screenshot({ path: `${DIR}/${W}-roles.png`, fullPage: true });
  const first = page.locator('a[href^="/roles/"]').first();
  if (await first.count()) {
    await first.click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${DIR}/${W}-role-detail.png`, fullPage: true });
  }
  log('phone-hr: done');
} finally {
  await browser.close();
}
