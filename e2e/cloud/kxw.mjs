// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('kxw.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// KXW-5 close-out proof (docs/KITCHEN-EXTRAS-WEB-PLAN.md KXW-5 + review W7): FR-017 scenario H as every extras role —
// KitchenManager, Cook, FinanceManager, Storekeeper, Admin — through the real /login, on a fresh KPROOF world. Per role:
// «الإنتاج»→«المواد الإضافية» (or its refusal), the order drawer's «+ طلب مادة إضافية», the extra drawer's buttons on a
// pending and an approved extra, and Home's extras rows; each visible button is checked against what the role's
// permissions and the extra's state allow (W7). Then, as the KitchenManager: the overlay stack (reduce dialog over the
// extra drawer over the order drawer — Escape one at a time, focus back), axe on the form / tab / drawer, and the
// 390 / 768 / 1440 sweep. Every step records the /api/ statuses (zero 403, zero 5xx) and the visible-GUID check; the
// Latin check runs on every extras surface. Writes the role table to results/kxw-roles.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chain, lib } from './chain.mjs';
import { latinWords, launch, log, login, Proof, visit } from './login.mjs';

// The API's kx proof runs name their stored KPROOF products «KPROOF-مكوّن زعفران KXF-a …» (named stored data, as w12's ALLOW).
const STORED_TAGS = ['KXF-a', 'KXF-b', 'KXF-c', 'KXF-d', 'KXF-e', 'KXF-f', 'KXF-g'];

const HERE = dirname(fileURLToPath(import.meta.url));
const proof = new Proof('kxw');
const browser = await launch();
const body = (orderId, productId, quantity, planId, reasonCategory = 'RecipeShortfall') => ({
  productionOrderId: orderId, productId, quantity, reasonCategory, reasonText: 'طلب تجريبي KPROOF', charge: 'Production', planId,
});
const BUTTONS = ['extra-approve', 'extra-reject', 'extra-cancel', 'extra-reduce'];
// What each role holds (the API's seeded role claims, read back at the start) decides the expected buttons (W7).
const PERMS = {};
const has = (role, p) => (PERMS[role] ?? []).includes(p);
/** W7: approve/reject = Approve + pending + canApprove (never on the caller's own); cancel = Cancel + pending|approved;
 * reduce = Cancel + approved + the order open (the order is read only with Production.View). */
function expected(role, state) {
  const out = [];
  if (state === 'PendingApproval' && has(role, 'Kitchen.Extras.Approve')) out.push('extra-approve', 'extra-reject');
  if (has(role, 'Kitchen.Extras.Cancel')) out.push('extra-cancel');
  if (state === 'Approved' && has(role, 'Kitchen.Extras.Cancel') && has(role, 'Kitchen.Production.View')) out.push('extra-reduce');
  return out.sort();
}

try {
  for (const role of ['KitchenManager', 'Cook', 'FinanceManager', 'Storekeeper', 'Admin']) {
    PERMS[role] = lib.sql(`select c."ClaimValue" from hr."AspNetRoles" r join hr."AspNetRoleClaims" c on c."RoleId"=r."Id" where r."Name"='${role}' and c."ClaimType"='permissions'`).split('\n').filter(Boolean);
  }
  const f = await chain();
  const { km } = f.tokens;
  const rice = await f.product('أرز KXW');
  const spice = await f.product('بهارات KXW');
  const ghee = await f.product('سمن KXW');
  await f.storeReceipt([[rice, 10, 100], [spice, 10, 40]]);
  await f.toKitchen([[rice, 10]]);
  await f.receipt(f.ids.main, [[ghee, 1, 260]]);
  const meal = await f.meal('أرز بالدجاج KXW', [[rice, 10]]);
  const plan = await f.plan([[meal, 10]]);
  await f.release(plan);
  const order = lib.sql1(`select o."Id" from kit."ProductionOrders" o join kit."ProductionPlanLines" l on l."Id"=o."PlanLineId" where l."PlanId"='${plan}'`);
  await f.waitStatus(order, lib.ORDER.Ready, 'KXW order Ready');
  // scenario H: the spices (80, within the limits → Approved at once) and the ghee (520 → pending the FinanceManager)
  const spiceX = await lib.api('POST', '/api/kitchen/extras', km, body(order, spice, 2, plan, 'SponsorTaste'), [201]);
  const gheeX = await lib.api('POST', '/api/kitchen/extras', km, body(order, ghee, 2, plan), [201]);
  log(`fixture ${f.tag}: order ${order}; spices ${spiceX.number} ${spiceX.status}; ghee ${gheeX.number} ${gheeX.status}`);

  const table = [];
  for (const role of ['KitchenManager', 'Cook', 'FinanceManager', 'Storekeeper', 'Admin']) {
    const s = await login(browser, role);
    const row = { role, tab: null, createButton: null, pending: null, approved: null, home: null, latin: [] };
    const viewsExtras = has(role, 'Kitchen.Extras.View');
    // «الإنتاج» → «المواد الإضافية», or its refusal
    const landed = await visit(s.page, '/kitchen/production?tab=extras&segment=all');
    if (viewsExtras) {
      await s.page.locator('[data-testid="extras-table"], ams-empty').first().waitFor({ timeout: 15000 });
      row.tab = 'shown';
      row.latin.push(...(await latinWords(s.page, 'main', { allow: STORED_TAGS })));
    } else {
      row.tab = landed.startsWith('/not-authorized') ? 'refused' : `NOT REFUSED (${landed})`;
    }
    proof.check(`${role}: «المواد الإضافية» ${viewsExtras ? 'shown' : 'refused'}`, viewsExtras ? row.tab === 'shown' : row.tab === 'refused', `${landed}`);
    await proof.step(s, `${role}: the extras tab`);

    // the order drawer's «+ طلب مادة إضافية» (only for a role that reads production orders)
    if (has(role, 'Kitchen.Production.View')) {
      await visit(s.page, `/kitchen/production?tab=orders&open=${order}`);
      await s.page.locator('.ams-drawer').first().waitFor({ timeout: 15000 });
      await s.page.locator('[data-testid="extras-section"]').waitFor({ timeout: 15000 }).catch(() => {});
      row.createButton = (await s.page.locator('[data-testid="order-request-extra"]').count()) > 0;
      const want = has(role, 'Kitchen.Extras.Create');
      proof.check(`${role}: «+ طلب مادة إضافية» ${want ? 'shown' : 'hidden'} on the open order`, row.createButton === want, `button ${row.createButton}`);
      row.latin.push(...(await latinWords(s.page, '.ams-drawer', { allow: STORED_TAGS })));
      await proof.step(s, `${role}: the order drawer`);
    }

    // the extra drawer's buttons, pending and approved
    if (viewsExtras) {
      for (const [x, state] of [[gheeX, 'PendingApproval'], [spiceX, 'Approved']]) {
        await visit(s.page, `/kitchen/production?tab=extras&segment=all&open=${x.id}`);
        const d = s.page.locator('.ams-drawer').last();
        await d.locator('[data-testid="extra-status"]').waitFor({ timeout: 15000 });
        await s.page.waitForTimeout(800); // the order read behind «تخفيض» settles
        const shown = [];
        for (const b of BUTTONS) if (await d.locator(`[data-testid="${b}"]`).count()) shown.push(b);
        const want = expected(role, state);
        row[state === 'PendingApproval' ? 'pending' : 'approved'] = shown.sort();
        proof.check(`W7 ${role} on a ${state} extra: buttons = permission × state`, JSON.stringify(shown.sort()) === JSON.stringify(want), `shown ${shown.join(', ') || 'none'}; expected ${want.join(', ') || 'none'}`);
        row.latin.push(...(await latinWords(s.page, '.ams-drawer', { allow: STORED_TAGS })));
        await proof.step(s, `${role}: the ${state} extra's drawer`);
      }
    }

    // Home: extras rows only for an approver, and only approvable ones (W4)
    await visit(s.page, '/home');
    await s.page.waitForTimeout(2500);
    row.home = await s.page.locator('[data-attention-id^="xtr:"]').count();
    const homeWant = has(role, 'Kitchen.Extras.Approve');
    proof.check(`W4 ${role}: Home extras rows ${homeWant ? '≥ 1 (the ghee)' : '0'}`, homeWant ? row.home >= 1 && (await s.page.locator(`[data-attention-id="xtr:${gheeX.id}"]`).count()) === 1 : row.home === 0, `rows ${row.home}`);
    await proof.step(s, `${role}: Home`);
    proof.check(`Arabic-only on ${role}'s extras surfaces`, row.latin.length === 0, row.latin.join(', ') || 'none');
    table.push(row);
    await s.context.close();
  }

  // ── KitchenManager: the overlay stack, axe and the responsive sweep ───────────────────────────────────────────
  const k = await login(browser, 'KitchenManager');
  const kp = k.page;
  await visit(kp, `/kitchen/production?tab=orders&open=${order}`);
  await kp.locator('[data-testid="extras-section"] [data-testid="extra-open"]').first().waitFor({ timeout: 15000 });
  await kp.locator(`[data-testid="extra-row"][data-number="${spiceX.number}"] [data-testid="extra-open"]`).click();
  const extraDrawer = kp.locator('.ams-drawer', { hasText: spiceX.number }).last();
  await extraDrawer.locator('[data-testid="extra-reduce"]').waitFor({ timeout: 15000 });
  await extraDrawer.locator('[data-testid="extra-reduce"]').click();
  await kp.locator('[data-testid="extra-reduce-dialog"]').waitFor();
  await proof.axe(k, 'extra reduce dialog');
  const count = async () => ({
    dialog: await kp.locator('[data-testid="extra-reduce-dialog"]').count(),
    drawers: await kp.locator('.ams-drawer:visible').count(),
  });
  const s0 = await count();
  await kp.keyboard.press('Escape');
  await kp.waitForTimeout(400);
  const s1 = await count();
  const focus1 = await kp.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid'));
  await kp.keyboard.press('Escape');
  await kp.waitForTimeout(400);
  const s2 = await count();
  const focus2 = await kp.evaluate(() => document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid'));
  await kp.keyboard.press('Escape');
  await kp.waitForTimeout(400);
  const s3 = await count();
  proof.check('Overlay stack: Escape closes the reduce dialog, then the extra drawer, then the order drawer — one at a time, focus returned each time',
    s0.dialog === 1 && s0.drawers === 2 && s1.dialog === 0 && s1.drawers === 2 && focus1 === 'extra-reduce' && s2.drawers === 1 && focus2 === 'extra-open' && s3.drawers === 0,
    `${JSON.stringify(s0)} → ${JSON.stringify(s1)} (focus ${focus1}) → ${JSON.stringify(s2)} (focus ${focus2}) → ${JSON.stringify(s3)}`);
  await proof.step(k, 'KitchenManager: overlay stack');

  await visit(kp, `/kitchen/production?tab=orders&open=${order}`);
  await kp.locator('[data-testid="order-request-extra"]').click();
  await kp.locator('.ams-drawer', { hasText: 'طلب مادة إضافية' }).last().locator('[data-testid="extra-meal-fixed"]').waitFor();
  await proof.axe(k, 'extra request form');
  await kp.keyboard.press('Escape');
  await visit(kp, '/kitchen/production?tab=extras&segment=all');
  await kp.locator('[data-testid="extras-table"]').waitFor();
  await proof.axe(k, 'extras tab');
  await proof.sweep(k, 'kxw-extras-tab', { table: true });
  await visit(kp, `/kitchen/production?tab=extras&segment=all&open=${gheeX.id}`);
  await kp.locator('.ams-drawer [data-testid="extra-status"]').waitFor();
  await proof.axe(k, 'extra drawer');
  await proof.sweep(k, 'kxw-extra-drawer', { drawer: '.ams-drawer' });
  await proof.step(k, 'KitchenManager: axe + sweep');
  await k.context.close();

  mkdirSync(join(HERE, 'results'), { recursive: true });
  writeFileSync(join(HERE, 'results', 'kxw-roles.json'), JSON.stringify(table, null, 2));
  log('role table:');
  for (const r of table) log(`  ${r.role.padEnd(15)} tab ${r.tab}; create ${r.createButton ?? '—'}; pending [${(r.pending ?? []).join(' ')}]; approved [${(r.approved ?? []).join(' ')}]; Home rows ${r.home}`);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
