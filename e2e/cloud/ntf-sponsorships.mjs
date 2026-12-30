// The notifications of «الكفالات» (association_docs#299), kinds 1 to 6, as «مدير النظام» on a computer and as «محاسب» on a phone,
// through the real /login. One sponsorship makes a matter of each kind, all told in one morning.
//   1. Each notification has its text and is called by a name or a number: never an amount, never a need's title.
//   2. Each opens at its action, filled for its record, and writes nothing: «تسجيل دفعة», the order of what is due, the sponsorship's
//      dates or «إغلاق البرنامج», «تأكيد», the order's window, «ربط بكفالة».
//   3. Three are finished there: a confirmed amount, another end, a linked need. Each notification then says «تم».
//   4. «محاسب» has the two kinds of payments alone; «تسجيل دفعة» is a bottom sheet on a phone.
// The morning comes when the day the kinds were told on is moved back in the stack's database (as ntfspn.mjs of the API does).
// Data: one KPROOF-NTFSPN social status and case type (reused); two families, a sponsor and two sponsorships each run (never deleted, BR-007).
//   node e2e/cloud/ntf-sponsorships.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR, must } from './api.mjs';
import { createFamily, familyHead } from './famlib.mjs';
import { failedCalls, fillDate, latinWords, launch, login, Proof, readUntil, settled, visit } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('ntf-sponsorships');
const run = new Date().toISOString().replace(/\D/g, '').slice(2, 14);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const day = (n) => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0, 10);
const list = (data) => (Array.isArray(data) ? data : data.items);
const KINDS = [1, 2, 3, 4, 5, 6];
const AMOUNT = 98765;
const TITLE = 'KPROOF سر طبي';

const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);
const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();
const morning = async () => {
  sql(`update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (${KINDS})`);
  await readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (${KINDS}) and "ToldOn" = date '${today}'`), (n) => n === '6', 40000);
};

// ─── data ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const admin = (method, path, body) => must('Admin', method, path, body);
const same = async (path, nameAr) => list(await admin('GET', path)).find((x) => x.nameAr === nameAr)?.id ?? (await admin('POST', path, { nameAr })).id;

async function seed() {
  const socialStatusId = await same('/api/social-statuses', 'KPROOF-NTFSPN حالة');
  const caseTypeIds = [await same('/api/case-types', 'KPROOF-NTFSPN نوع')];
  const need = async (name, due) => {
    const nameAr = `KPROOF-NTFSPN ${name} ${run}`;
    const { id: familyId } = await createFamily((m, path, body) => admin(m, path, body), { fullNameAr: nameAr, socialStatusId, caseTypeIds, head: familyHead(nameAr) });
    const { id } = await admin('POST', `/api/spn/families/${familyId}/needs`, {
      need: { beneficiaryId: null, titleAr: TITLE, kind: 'OneTime', nature: 'Cash', durationTypeId: null, dueDate: day(due), endDate: null, itemId: null, warehouseId: null, priceSource: 'Manual', notes: null },
      cost: { quantity: null, unitPrice: null, amount: AMOUNT }, cashAlternative: null,
    });
    await admin('POST', `/api/spn/needs/${id}/submit`);
    return { id, nameAr };
  };
  const sponsor = { nameAr: `KPROOF-NTFSPN كافل ${run}` };
  sponsor.id = (await admin('POST', '/api/suppliers', { nameAr: sponsor.nameAr, supplierType: 'DonorIndividual', phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF-NTFSPN' })).id;
  const sponsorship = async (name, endDate, needId) => {
    const nameAr = `KPROOF-NTFSPN ${name} ${run}`;
    const { id } = await admin('POST', '/api/spn/sponsorships', {
      type: 'Direct', sponsorship: { nameAr, targetFamilies: null, startDate: day(-100), endDate, notes: null },
      sponsor: { supplierId: sponsor.id, share: 'Full', paysIn: 'Cash', durationTypeId: null, amount: null, startDate: day(-100), endDate: null, notes: null },
    });
    await admin('POST', `/api/spn/sponsorships/${id}/activate`);
    await admin('POST', `/api/spn/sponsorships/${id}/assignments`, { needId, memberId: null, fromDate: day(-100) });
    const { sponsorship: { number }, members } = await admin('GET', `/api/spn/sponsorships/${id}`);
    return { id, nameAr, number, memberId: members[0].id };
  };
  const late = await sponsorship('كفالة أولى', day(10), (await need('أسرة أولى', -1)).id);
  const ordered = await sponsorship('كفالة ثانية', null, (await need('أسرة ثانية', 0)).id);
  const { rows } = await admin('GET', `/api/spn/due?sponsorshipId=${ordered.id}`);
  const order = { id: (await admin('POST', '/api/spn/orders', { sponsorshipId: ordered.id, kind: 'Cash', rows: rows.map((r) => ({ assignmentId: r.assignmentId, day: r.day })), notes: null })).id };
  order.number = (await admin('GET', `/api/spn/orders/${order.id}`)).order.number;
  const payment = await admin('POST', `/api/spn/sponsorships/${late.id}/payments`, { memberId: late.memberId, amount: 1234, paidOn: today, reference: 'KPROOF-NTFSPN', notes: null });
  const alone = await need('أسرة ثالثة', 20);
  sql(`update spn."Payments" set "CreatedAtUtc" = "CreatedAtUtc" - interval '1 day' where "Id" = '${payment.id}';
    update spn."Orders" set "CreatedAtUtc" = "CreatedAtUtc" - interval '3 days' where "Id" = '${order.id}';
    update spn."Needs" set "ApprovedAtUtc" = "ApprovedAtUtc" - interval '3 days' where "Id" = '${alone.id}'`);
  return { sponsor, late, ordered, order, payment, alone };
}

// ─── the page ───────────────────────────────────────────────────────────────────────────────────────────────────────
const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });
const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const shot = (s, name) => (shots ? s.page.screenshot({ path: `${shots}/ntf-sponsorships-${s.role}-${name}.png` }) : null);
const rowWith = (page, title, name) => listWindow(page).locator('[data-notification]').filter({ hasText: title }).filter({ hasText: name }).first();

async function openList(page) {
  await page.locator('[data-testid="bell"] button').click();
  await listWindow(page).locator('[data-notification]').first().waitFor({ timeout: 20000 });
  await settled(page);
}
/** Presses a notification of one record, from a page that is not its own: its window is `at`, and nothing was written on the way. */
async function opens(s, title, name, at, label) {
  await visit(s.page, '/home');
  await openList(s.page);
  const from = s.net.length;
  await rowWith(s.page, title, name).locator('[data-testid="notification-open"]').click();
  await at.first().waitFor({ timeout: 30000 });
  await settled(s.page);
  const wrote = s.net.slice(from).filter((c) => c.method !== 'GET' && !c.path.startsWith('/api/notifications/')).map((c) => `${c.method} ${c.path}`);
  proof.check(`${s.role}: ${label}, and nothing is written`, wrote.length === 0, wrote.join(' '));
  const latin = await latinWords(s.page, '[role="dialog"]');
  proof.check(`${s.role}: ${label}: Arabic only`, latin.length === 0, latin.join(' '));
  await proof.step(s, label);
}
const done = async (title, name) => {
  const rows = list(await admin('GET', '/api/notifications?pageSize=50'));
  return rows.find((n) => n.titleAr === title && n.lineAr === name)?.isDone;
};
const finished = async (title, name) => proof.check(`«${title}» says «تم»`, await readUntil(() => done(title, name), Boolean, 40000));

const browser = await launch();
try {
  await morning(); // what was there before
  const d = await seed();
  await morning();
  const all = [
    ['تأخر دفع كفيل', d.sponsor.nameAr], ['كفالة بانتظار الصرف', d.late.number], ['قرب انتهاء كفالة', d.late.number],
    ['مبلغ من كفيل بانتظار التأكيد', d.sponsor.nameAr], ['أمر صرف بانتظار الإكمال', d.order.number], ['احتياج بلا كفالة', d.alone.nameAr],
  ];

  const s = await login(browser, 'Admin');
  const { page } = s;
  await visit(page, '/home');
  await openList(page);
  for (const [title, name] of all) proof.check(`«${title}» is there, by its name`, (await rowWith(page, title, name).count()) === 1, name);
  const text = spaces(await listWindow(page).innerText());
  proof.check('no amount and no title of a need', !/98[,٬]?765|1[,٬]?234/.test(text) && !text.includes('سر طبي'));
  await shot(s, 'list');
  await proof.axe(s, 'the list');

  const payment = page.locator('[role="dialog"]', { hasText: 'تسجيل دفعة' });
  await opens(s, ...all[0], payment, '1: «تسجيل دفعة»');
  await payment.locator('app-spn-lookup-picker input').first().fill('كفالة');
  await proof.until('1: only the sponsorships of that sponsor are offered', async () => {
    const offered = (await page.locator('[role="option"]').allInnerTexts()).map(spaces);
    return offered.length === 2 && offered.every((o) => o.includes(run));
  }, async () => (await page.locator('[role="option"]').allInnerTexts()).map(spaces).join(' | '));
  await shot(s, 'payment');

  const order = page.locator('[role="dialog"]', { hasText: 'إعداد أمر صرف' });
  await opens(s, ...all[1], order, '2: the order of what is due');
  proof.check('2: filled for that sponsorship', spaces(await order.innerText()).includes(d.late.number), spaces(await order.innerText()));
  await proof.until('2: and the address no longer asks for it', () => new URL(page.url()).search === '?tab=due', () => page.url());
  await shot(s, 'order-new');

  const sponsorship = page.locator('[role="dialog"]', { hasText: 'تعديل الكفالة' });
  await opens(s, ...all[2], sponsorship, '3: the sponsorship\'s dates');
  await shot(s, 'end');
  await fillDate(sponsorship.locator('ams-field', { hasText: 'تاريخ النهاية' }), day(90));
  await sponsorship.getByRole('button', { name: 'حفظ', exact: true }).click();
  await finished(...all[2]);

  const confirm = page.locator('[role="dialog"]', { hasText: 'تأكيد الدفعة' });
  await opens(s, ...all[3], confirm, '4: «تأكيد الدفعة»');
  proof.check('4: it says whose it is and how much', spaces(await confirm.innerText()).includes(`${d.sponsor.nameAr} · 1,234.00`), spaces(await confirm.innerText()));
  await shot(s, 'confirm');
  await confirm.getByRole('button', { name: 'تأكيد', exact: true }).click();
  await finished(...all[3]);

  const made = page.locator('[role="dialog"]', { hasText: `أمر الصرف ${d.order.number}` });
  await opens(s, ...all[4], made, '5: the order\'s window');
  proof.check('5: «تنفيذ» is there', (await made.getByRole('button', { name: 'تنفيذ', exact: true }).count()) === 1);
  await shot(s, 'order');

  const link = page.locator('[role="dialog"]', { hasText: 'ربط بكفالة' });
  await opens(s, ...all[5], link, '6: «ربط بكفالة»');
  await link.getByText(d.alone.nameAr).first().waitFor({ timeout: 20000 });
  proof.check('6: it names the family, never the title', !spaces(await link.innerText()).includes('سر طبي'));
  await proof.axe(s, '«ربط بكفالة»');
  await link.locator('app-spn-lookup-picker input').first().fill(d.ordered.number);
  await page.getByRole('option').filter({ hasText: d.ordered.number }).first().click();
  await proof.until('6: the need is put on the sponsor of that sponsorship', async () => spaces(await link.locator('select').innerText()).includes(d.sponsor.nameAr));
  await shot(s, 'link');
  await link.getByRole('button', { name: 'ربط', exact: true }).click();
  await finished(...all[5]);

  const phone = await login(browser, 'Accountant', { viewport: { width: 390, height: 844 }, touch: true });
  await visit(phone.page, '/home');
  await openList(phone.page);
  const theirs = [];
  for (const [title, name] of all) if (await rowWith(phone.page, title, name).count()) theirs.push(title);
  proof.check('Accountant: the two kinds of payments alone', theirs.join() === `${all[0][0]},${all[3][0]}`, theirs.join(' | '));
  await shot(phone, 'list');
  const sheet = phone.page.locator('[role="dialog"]', { hasText: 'تسجيل دفعة' });
  await opens(phone, ...all[0], sheet, '«تسجيل دفعة» on a phone');
  const box = await sheet.boundingBox();
  proof.check('Accountant: a bottom sheet over the whole width', box.x === 0 && box.width === 390 && Math.abs(box.y + box.height - 844) <= 1, JSON.stringify(box));
  proof.check('Accountant: no sideways scroll', (await phone.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
  await shot(phone, 'payment');

  for (const each of [s, phone]) {
    const failed = failedCalls(each.net);
    proof.check(`${each.role}: no failed call`, failed.length === 0, JSON.stringify(failed));
    await each.context.close();
  }
} catch (e) {
  proof.fail(e.stack ?? String(e));
} finally {
  await browser.close();
  proof.finish();
}
