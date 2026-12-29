// KV2-RV (web): the item page with the API's new stock-unit rule. An item named by a draft document shows the hint, and a
// unit change is refused with the server's sentence (409 Item.UomOpenWork).
//   AMS_KV2RV_ITEM=<item id> node e2e/cloud/kv2rv.mjs   (the API's `inv3 rv` RV1.5 item: «KPROOF دقيق مراجعة …», a Draft OB)
import { launch, login, log, WEB_URL } from './login.mjs';

const itemId = process.env.AMS_KV2RV_ITEM;
if (!itemId) throw new Error('AMS_KV2RV_ITEM is not set (an item with a Draft document).');
const browser = await launch();
let failed = 0;
const check = (ok, what) => {
  log(`${ok ? 'PASS' : 'FAIL'} ${what}`);
  if (!ok) failed++;
};
try {
  const { page } = await login(browser, 'Admin');
  await page.goto(`${WEB_URL}/inventory/items/${itemId}?section=data`);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('item-edit').locator('button').click();
  const unit = page.getByTestId('item-edit-dialog').getByTestId('item-uom');
  await unit.waitFor();
  check((await unit.innerText()).includes('مستند مسودة أو في الطريق'), 'the unit hint is shown');
  const select = unit.locator('select');
  const current = await select.inputValue();
  const other = await select.locator('option').evaluateAll((os, cur) => os.map((o) => o.value).find((v) => v && v !== cur), current);
  await select.selectOption(other);
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(`/api/inventory/items/${itemId}`) && r.request().method() === 'PUT'),
    page.getByTestId('item-edit-dialog').getByTestId('dialog-save').locator('button').click(),
  ]);
  const body = await res.json().catch(() => ({}));
  log(`  PUT -> ${res.status()} ${body.title}`);
  check(res.status() === 409 && body.title === 'Item.UomOpenWork', 'the server refuses the change (409 Item.UomOpenWork)');
  const text = await page.locator('body').innerText();
  check(text.includes('يوجد مستند مسودة أو قيد النقل'), 'the page shows the server sentence');
} finally {
  await browser.close();
}
log(failed ? `kv2rv: ${failed} failed` : 'kv2rv: all pass');
process.exit(failed ? 1 : 0);
