// Linux cloud container only. RD2-R3 (redesign v2): routes, redirects, nav items and the cross-module pickers' wording, as
// Admin (and the Storekeeper for the nav) through the real /login. Read-only.
//   node e2e/cloud/rd2-r3.mjs
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNav, launch, log, login, Proof, visit } from './login.mjs';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'redesign-shots', 'r3');
mkdirSync(SHOTS, { recursive: true });
const proof = new Proof('rd2-r3');
const browser = await launch();
try {
  const s = await login(browser, 'Admin');
  const [res] = await Promise.all([s.page.waitForResponse((r) => r.url().includes('/api/families?')), visit(s.page, '/beneficiaries')]);
  const id = (await res.json())[0]?.id;
  const redirects = [
    ['/families', '/beneficiaries'],
    ['/families?tab=waiting', '/beneficiaries/waiting'],
    ['/families/list', '/beneficiaries'],
    ['/beneficiaries/list', '/beneficiaries'],
    ['/beneficiaries/needs', '/beneficiaries'],
    [`/families/${id}`, `/beneficiaries/${id}`],
    [`/beneficiaries/${id}`, `/beneficiaries/${id}`],
  ];
  for (const [from, to] of redirects) {
    const at = await visit(s.page, from);
    proof.check(`redirect ${from} → ${to}`, new URL(`http://x${at}`).pathname === to, at);
  }
  await visit(s.page, '/beneficiaries');
  const nav = await collectNav(s.page);
  log(`bensup items: ${JSON.stringify(nav.items.bensup)}`);
  proof.check('the module group holds المستفيدون then قائمة الانتظار (R3; sponsors and settings land in R6/R4)', JSON.stringify(nav.items.bensup?.slice(0, 2)) === '["bens","bwait"]', JSON.stringify(nav.items.bensup));
  proof.check('the vendor Suppliers page moved to «المخزون»', (nav.items.inv ?? []).includes('sups'), JSON.stringify(nav.items.inv));
  const groupLabel = await s.page.locator('[data-group-id="bensup"]').first().innerText();
  proof.check('the group reads «المستفيدون والكفلاء»', groupLabel.includes('المستفيدون والكفلاء'), groupLabel.slice(0, 60));
  proof.check('Finance keeps «الكفالات» (fspn)', (nav.items.fin ?? []).includes('fspn'), JSON.stringify(nav.items.fin));
  const body = await s.page.locator('body').innerText();
  proof.check('no «رب الأسرة» / «الأسر والمستفيدون» on the list page', !/رب الأسرة|الأسر والمستفيدون/.test(body), '');
  await proof.step(s, 'beneficiaries list', { expectUrl: '/beneficiaries' });

  // the cross-module pickers say «المستفيد» (shots for PROGRESS)
  const pickers = [
    // INV2-S8: the distribution / return forms are the stock entry form (Issue/Family, Receipt/FamilyReturn).
    // INV3-W: V3 — the family issue is a new stock issue document. A V3 return has no form of its own (it is made from a
    // submitted issue, «إرجاع» on its page, and copies the issue's family), so the return picker step is gone.
    ['inventory-distribution', '/inventory/documents/new?type=StockIssue&issueTo=Family', 'المستفيد'],
    ['finance-sponsorships', '/finance/sponsorships?tab=sponsorships&new=1', 'المستفيد'],
    ['finance-reports-rs3', '/reports?m=finance&r=rs3', 'المستفيد'],
    ['kitchen-meal-distributions', '/kitchen/distributions', 'مستفيد'],
  ];
  for (const [name, path, word] of pickers) {
    await visit(s.page, path);
    await s.page.waitForTimeout(600);
    await s.page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
    const text = await s.page.locator('body').innerText();
    proof.check(`${name}: says «${word}», never «الأسرة»`, text.includes(word) && !text.includes('الأسرة '), '');
  }
  await s.context.close();

  const k = await login(browser, 'Storekeeper');
  const knav = await collectNav(k.page);
  proof.check('Storekeeper (View): sees المستفيدون and قائمة الانتظار', ['bens', 'bwait'].every((x) => knav.items.bensup?.includes(x)), JSON.stringify(knav.items.bensup));
  await proof.step(k, 'storekeeper landing');
  await k.context.close();
} finally {
  await browser.close();
  proof.finish();
}
