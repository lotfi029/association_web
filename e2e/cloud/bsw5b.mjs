// BS-W5b live proof (the sponsorship dashboard and the R-S1 … R-S4 reports, BS-A9), against the API in
// data/reference/bs-baseline.ts (7f2cadd). UI = API JSON = SQL with the A9 predicates (K4: this database differs from the
// API session's A9.5 numbers, quoted beside them in PROGRESS).
// 6. Admin, «لوحة الكفالات» with «كل الصناديق»: every tile = the API's JSON = SQL (P3: Open installments of Active /
//    Suspended / Cancelled sponsorships; late = the D1 rule with each sponsor's grace; paid out / collected net of reversals);
// 7. the sponsors table = the API's first 20 (order and names), «عرض N من M كفيل مستحق عليه» = sponsorsTotal, no footer;
//    a KPROOF sponsor's «اتصال» / «واتساب» are the normalised tel: / wa.me links, a phone-less sponsor reads «—»;
// 8. «عرض الكل» opens R-S2 in a new tab with the month and fund filled in (W-R8); its first 20 = the dashboard's, its late
//    total = the dashboard's; R-S2 total = Σ rows (API, unpaged); the page is requested 0-based with pageSize (K2);
// 9. R-S1's current month = the dashboard's current month;  10. R-S3's total = paidOutInRange;
// 11. each CSV downloads with dd/MM/yyyy dates and no ISO date;  R-S4 has «هاتف الكافل» and a fund filter; «تقرير الكفالات»
//     has no «رصيد دائن»;
// 12. a KitchenAccountant without Finance.Reports.Export (an override deny that lapses in 15 min) sees no CSV button;
// 13. the same KitchenAccountant asking for the General fund reads «غير موجود أو خارج صناديقك»;  14. every step: 0 × 403.
// SPM (sponsorships by month, plan §4.1/§4.3): RETIRED. This proof drove the installment-model screens the plan replaces
// (the old «لوحة الكفالات» tiles and the installment create form). Their successors are e2e/cloud/spm-w1.mjs (forms),
// spm-w2.mjs (dashboard = cards = API = SQL) and spm-z.mjs (acceptance walk); the legacy API rules are still proved by the
// API's kproof `bs` (A5, A9) on Model-1 rows. Kept for history; it exits at once unless AMS_RUN_RETIRED=1.
if (process.env.AMS_RUN_RETIRED !== '1') {
  console.log(`${new URL(import.meta.url).pathname.split('/').pop()}: retired by SPM - see spm-w1/w2/z (0 steps, 0 failures)`);
  process.exit(0);
}
import { chain, finlib, lib } from './chain.mjs';
import { latinWords, launch, log, login, plainText, Proof, visit, WEB_URL } from './login.mjs';

const proof = new Proof('bsw5b');
const browser = await launch();
const text = async (loc) => plainText(await loc.innerText()).replace(/\s+/g, ' ').trim();
/** The first number in a money text («108,500.00 ج.م.» → 108500); NaN when there is none (and a NaN never passes). */
const amount = (s) => {
  const m = plainText(s).match(/-?[\d,]+(?:\.\d+)?/);
  return m ? Number(m[0].replace(/,/g, '')) : NaN;
};
const res = (page, pathPart) => page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith(pathPart));
const addMonths = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, d)).toISOString().slice(0, 10);
};

try {
  const f = await chain();
  const fin = await finlib();
  const ff = await fin.financeFixture(f, { scoped: true });
  const admin = f.tokens.admin;
  const fm = ff.tokens.financemanager;
  const GEN = fin.FUND.general();
  const tag = f.tag;
  const today = lib.today();
  const monthStart = `${today.slice(0, 7)}-01`;
  const sql1 = (q) => lib.sql1(q);

  // --- data: a KPROOF donor with a typed phone, owing a large monthly amount (so it heads the list) ------------------------
  const donorName = `KPROOF-كافل لوحة ${tag}`;
  const { id: donor } = await lib.api('POST', '/api/suppliers', admin, {
    nameAr: donorName, supplierType: 'DonorIndividual', phone: '010 1234-5678', email: null, address: null, contactPerson: null, taxNumber: null, notes: 'KPROOF BS-W5b',
  }, [201]);
  const accountId = await fin.createAccount(fm, { nameAr: `KPROOF-خزينة لوحة ${tag}`, fundId: GEN, opening: 100 });
  const { id: spn } = await lib.api('POST', '/api/finance/sponsorships', admin, {
    sponsorSupplierId: donor, familyId: f.ids.beneficiary, fundId: GEN, categoryId: null, amount: 90000, preset: 'Monthly', intervalUnit: null,
    intervalCount: null, startDate: addMonths(monthStart, -2), endDate: null, purpose: `KPROOF BS5b ${tag}`, notes: null,
  }, [201]);
  await lib.api('POST', `/api/finance/sponsorships/${spn}/activate`, admin, undefined, [204]);
  const { id: pay } = await lib.api('POST', `/api/finance/sponsorships/${spn}/payments`, admin, { amount: 30000, date: today, accountId, paymentMethod: null, reference: null, notes: null }, [201]);
  await fin.approve(fm, pay);
  log(`data ${tag}: donor ${donorName} (010 1234-5678), sponsorship ${spn} 90,000/month from ${addMonths(monthStart, -2)}, 30,000 paid`);

  // --- 5b. BS-W7 (C-4): the dashboard fund follows the header fund until the user picks one ------------------------------
  {
    const c4 = await login(browser, 'Admin');
    await visit(c4.page, '/finance/sponsorships');
    const dashC4 = c4.page.getByTestId('sponsorship-dashboard');
    await dashC4.waitFor();
    await c4.page.waitForLoadState('networkidle');
    const headerSel = c4.page.locator('#app-shell-fund-scope');
    const dashSel = dashC4.getByTestId('dashboard-filters').locator('select');
    const funds = (await headerSel.locator('option').evaluateAll((os) => os.map((o) => o.value))).filter((v) => v !== 'all');
    const sent = [];
    c4.page.on('request', (r) => {
      if (r.url().includes('/api/finance/sponsorships/dashboard')) sent.push(new URL(r.url()).searchParams.get('fundId') ?? '');
    });
    const switchHeader = async (value) => {
      const [r] = await Promise.all([res(c4.page, '/api/finance/sponsorships/dashboard'), headerSel.selectOption(value)]);
      await c4.page.waitForLoadState('networkidle');
      return new URL(r.url()).searchParams.get('fundId') ?? '';
    };
    const [fa, fb, fc] = funds;
    const followA = await switchHeader(fa);
    const followB = await switchHeader(fb);
    const followC = await switchHeader(fc ?? fa);
    const shownC = await dashSel.inputValue();
    proof.check('C-4: with no pick, the dashboard follows every header switch (A → B → C): the request and the filter',
      followA === fa && followB === fb && followC === (fc ?? fa) && shownC === (fc ?? fa), `header ${[fa, fb, fc ?? fa].length} switches → requests ${[followA, followB, followC].map((x) => (x ? 'fund' : 'all')).join(',')}, matches ${followA === fa && followB === fb && followC === (fc ?? fa)}; filter matches ${shownC === (fc ?? fa)}`);
    await dashSel.selectOption('');
    const [picked] = await Promise.all([res(c4.page, '/api/finance/sponsorships/dashboard'), dashC4.getByRole('button', { name: 'تطبيق' }).click()]);
    await c4.page.waitForLoadState('networkidle');
    const before = sent.length;
    await headerSel.selectOption(fa);
    await c4.page.waitForTimeout(2000);
    proof.check('C-4: after the user picks «كل الصناديق», a header switch no longer moves the filter (no new request, still «كل الصناديق»)',
      !new URL(picked.url()).searchParams.has('fundId') && sent.length === before && (await dashSel.inputValue()) === '', `picked request ${new URL(picked.url()).search}; requests after the switch ${sent.length - before}; filter «${await dashSel.inputValue()}»`);
    await proof.step(c4, 'C-4 dashboard fund follows the header');
    await headerSel.selectOption('all');
    await c4.context.close();
  }

  // --- 6. the dashboard = API = SQL ------------------------------------------------------------------------------------------
  const ad = await login(browser, 'Admin');
  await visit(ad.page, '/finance/sponsorships');
  const dash = ad.page.getByTestId('sponsorship-dashboard');
  await dash.waitFor();
  // The list tab carries its overdue badge count («الكفالات 71»).
  const tabs = (await ad.page.locator('.hub [role="tab"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  await dash.getByTestId('dashboard-filters').locator('select').selectOption('');
  const [dashRes] = await Promise.all([res(ad.page, '/api/finance/sponsorships/dashboard'), dash.getByRole('button', { name: 'تطبيق' }).click()]);
  const dashUrl = new URL(dashRes.url());
  const api = await dashRes.json();
  await ad.page.waitForLoadState('networkidle');
  const ui = {
    required: amount(await dash.getByTestId('current-required').innerText()),
    collected: amount(await dash.getByTestId('current-collected').innerText()),
    remaining: amount(await dash.getByTestId('current-remaining').innerText()),
    late: amount(await dash.getByTestId('late-earlier').innerText()),
    lastPaidOut: amount(await dash.getByTestId('last-paid-out').innerText()),
    lastCollected: amount(await dash.getByTestId('last-collected').innerText()),
    rangePaidOut: amount(await dash.getByTestId('range-paid-out').innerText()),
    rangeCollected: amount(await dash.getByTestId('range-collected').innerText()),
  };
  const currentHead = await text(dash.getByTestId('tile-current').locator('.ams-card__head, header').first()).catch(() => '');
  const sqlTotals = (where) => sql1(`select
      coalesce(sum(case when t."Type" = 1 and t."SponsorshipId" is not null then t."Amount"
                        when t."Type" = 5 and o."Type" = 1 and o."SponsorshipId" is not null then -t."Amount" else 0 end), 0) || ' ' ||
      coalesce(sum(case when t."Type" = 2 and t."PayeeFamilyId" in (select "FamilyId" from fin."Sponsorships" where "Status" <> 1) then t."Amount"
                        when t."Type" = 5 and o."Type" = 2 and o."PayeeFamilyId" in (select "FamilyId" from fin."Sponsorships" where "Status" <> 1) then -t."Amount" else 0 end), 0)
      from fin."FinancialTransactions" t left join fin."FinancialTransactions" o on o."Id" = t."ReversesTransactionId"
      where t."Status" = 3 ${where}`).split(' ').map(Number);
  const [rc, rp] = sqlTotals(`and t."Date" between '${api.range.from}' and '${api.range.to}'`);
  const [lc, lp] = sqlTotals(`and t."Date" between '${api.lastMonth.monthStart}' and '${api.lastMonth.monthEnd}'`);
  const cm = sql1(`select coalesce(sum(i."ExpectedAmount"), 0) || ' ' || coalesce(sum(i."PaidAmount"), 0) || ' ' || count(distinct s."Id") || ' ' || count(distinct s."SponsorSupplierId")
      from fin."SponsorshipInstallments" i join fin."Sponsorships" s on s."Id" = i."SponsorshipId"
      where s."Status" in (2, 3, 5) and i."State" = 1 and i."DueDate" between '${api.currentMonth.monthStart}' and '${api.currentMonth.monthEnd}'`).split(' ').map(Number);
  const le = Number(sql1(`select coalesce(sum(i."ExpectedAmount" - i."PaidAmount"), 0) from fin."SponsorshipInstallments" i join fin."Sponsorships" s on s."Id" = i."SponsorshipId"
      left join fin."SponsorSettings" ss on ss."SupplierId" = s."SponsorSupplierId"
      where s."Status" in (2, 3, 5) and i."State" = 1 and i."DueDate" < '${api.currentMonth.monthStart}' and i."PeriodStart" <= '${today}' and i."PaidAmount" < i."ExpectedAmount"
        and i."DueDate" + coalesce(ss."GraceDays", (select "Value"::int from fin."Settings" where "Key" = 'Finance.SponsorshipGraceDays')) <= '${today}'`));
  proof.check('«لوحة الكفالات» is the first tab; the request is 1 Jan → today with no fund («كل الصناديق»)',
    tabs[0] === 'لوحة الكفالات' && tabs[1].startsWith('الكفالات') && dashUrl.searchParams.get('from') === `${today.slice(0, 4)}-01-01` && dashUrl.searchParams.get('to') === today && !dashUrl.searchParams.has('fundId'),
    `tabs ${tabs.join(' | ')}; ${dashUrl.search}`);
  const sql = { required: cm[0], collected: cm[1], remaining: cm[0] - cm[1], late: le, lastPaidOut: lp, lastCollected: lc, rangePaidOut: rp, rangeCollected: rc };
  const apiFig = {
    required: api.currentMonth.required, collected: api.currentMonth.collected, remaining: api.currentMonth.remaining, late: api.lateEarlierMonths,
    lastPaidOut: api.lastMonth.paidOut, lastCollected: api.lastMonth.collected, rangePaidOut: api.paidOutInRange, rangeCollected: api.collectedInRange,
  };
  const keys = Object.keys(sql);
  const bad = keys.filter((k) => !Number.isFinite(ui[k]) || !(Math.abs(ui[k] - apiFig[k]) <= 0.005) || !(Math.abs(apiFig[k] - sql[k]) <= 0.005));
  proof.check('every tile: UI = API = SQL (P3 predicates, D1 late rule with each sponsor\'s grace, money net of reversals)', bad.length === 0,
    keys.map((k) => `${k} ${ui[k]}/${apiFig[k]}/${sql[k]}`).join('; ') + (bad.length ? ` — differ: ${bad.join(',')}` : ''));
  proof.check('«المطلوب هذا الشهر» counts: x كفالة · y كفلاء = API = SQL', api.currentMonth.sponsorships === cm[2] && api.currentMonth.sponsors === cm[3] && currentHead.includes(`${cm[2]} كفالة`),
    `API ${api.currentMonth.sponsorships}/${api.currentMonth.sponsors}, SQL ${cm[2]}/${cm[3]}; «${currentHead}»`);
  await proof.step(ad, 'sponsorship dashboard (all funds)');
  const words = await latinWords(ad.page, '[data-testid="sponsorship-dashboard"]', { allow: [tag] });
  proof.check('the dashboard: Arabic only', words.length === 0, words.join(', ') || 'none');

  // --- 7. the sponsors table -------------------------------------------------------------------------------------------------
  const rows = dash.getByTestId('sponsor-row');
  const names = (await rows.locator('td:first-child').allInnerTexts()).map((t) => t.trim());
  const shown = await text(dash.getByTestId('sponsors-shown'));
  const tfoot = await dash.getByTestId('sponsors-table').locator('tfoot').count();
  proof.check('the table = the API\'s first 20 (order, names); «عرض N من M كفيل مستحق عليه» = sponsorsTotal; no footer row (W-R1)',
    JSON.stringify(names) === JSON.stringify(api.sponsors.map((s) => s.sponsorNameAr)) && names.length <= 20 && shown === `عرض ${api.sponsors.length} من ${api.sponsorsTotal} كفيل مستحق عليه` && tfoot === 0,
    `${names.length} rows, first «${names[0]}»; «${shown}»; tfoot ${tfoot}`);
  const mine = rows.filter({ hasText: donorName });
  const call = await mine.getByTestId('sponsor-call').getAttribute('href');
  const wa = await mine.getByTestId('sponsor-wa').getAttribute('href');
  const phoneless = api.sponsors.find((s) => !s.phone);
  const phonelessCell = phoneless ? await text(rows.filter({ hasText: phoneless.sponsorNameAr }).first().locator('td').nth(1)) : '—';
  proof.check('«010 1234-5678» → tel:01012345678 and https://wa.me/201012345678; a sponsor with no phone reads «—» (W-R6)',
    call === 'tel:01012345678' && wa === 'https://wa.me/201012345678' && phonelessCell === '—',
    `${call} · ${wa}; phone-less «${phoneless?.sponsorNameAr ?? 'none on the page'}» → «${phonelessCell}»`);

  // --- 8. «عرض الكل» → R-S2 in a new tab ----------------------------------------------------------------------------------
  const allHref = await dash.getByTestId('sponsors-all').getAttribute('href');
  const rs2Page = await ad.context.newPage();
  const rs2Calls = [];
  rs2Page.on('request', (r) => {
    if (r.url().includes('/reports/sponsorships/sponsors-due')) rs2Calls.push(new URL(r.url()));
  });
  await rs2Page.goto(new URL(allHref, WEB_URL).toString());
  await rs2Page.locator('[data-report-view="rs2"]').waitFor({ timeout: 20000 });
  await rs2Page.waitForLoadState('networkidle');
  // UIA-R: the filters are chips — open the month chip to read its field; an empty fund has no chip (it sits under «+ فلتر»).
  await rs2Page.click('[data-chip="month"] .rchip__main');
  // DF-W1: a month field reads «أكتوبر 2026» until it is edited; focused, it shows its mm/yyyy text.
  await rs2Page.locator('[data-editor="month"] input[data-date]').focus();
  const monthInput = await rs2Page.locator('[data-editor="month"] input[data-date]').inputValue();
  const fundSelect = (await rs2Page.locator('[data-chip="fundId"]').count()) ? await rs2Page.locator('[data-chip="fundId"] .rchip__value').innerText() : '';
  const rs2Names = (await rs2Page.locator('[data-report-view="rs2"] table').first().locator('tbody tr td:first-child').allInnerTexts()).map((t) => t.trim());
  const rs2Late = await text(rs2Page.locator('ams-metric', { hasText: 'متأخرات الشهور السابقة' }));
  const call0 = rs2Calls[0];
  const due = await lib.api('GET', '/api/finance/reports/sponsorships/sponsors-due', admin);
  const sumDue = Math.round(due.rows.reduce((a, x) => a + x.totalDue, 0) * 100) / 100;
  proof.check('«عرض الكل» → R-S2 in a new tab: month and fund pre-filled (W-R8); its first 20 = the dashboard\'s; late = the dashboard\'s; page=0&pageSize=20 (K2; RD2 M6: the default page size is 20)',
    allHref.includes('r=rs2') && monthInput === `${today.slice(5, 7)}/${today.slice(0, 4)}` && fundSelect === '' && JSON.stringify(rs2Names.slice(0, names.length)) === JSON.stringify(names)
      && amount(rs2Late) === api.lateEarlierMonths && call0?.searchParams.get('page') === '0' && call0?.searchParams.get('pageSize') === '20' && call0?.searchParams.get('month') === today.slice(0, 7),
    `${allHref}; month «${monthInput}», fund «${fundSelect}»; rows ${rs2Names.length}; «${rs2Late}»; ${call0?.search}`);
  proof.check('R-S2 total = Σ rows (API, unpaged)', Math.abs(due.total.totalDue - sumDue) < 0.005, `total ${due.total.totalDue}, Σ ${sumDue}, ${due.rows.length} sponsors`);
  await proof.step({ ...ad, page: rs2Page }, 'R-S2 from «عرض الكل»');
  const rs2Words = await latinWords(rs2Page, '[data-report-view="rs2"]', { allow: [tag] });
  proof.check('R-S2: Arabic only', rs2Words.length === 0, rs2Words.join(', ') || 'none');
  await rs2Page.close();

  // --- 9. R-S1, 10. R-S3, 11. CSV ---------------------------------------------------------------------------------------
  const csvCheck = async (page, key) => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('report-csv').click()]);
    const path = await download.path();
    const body = (await import('node:fs')).readFileSync(path, 'utf8');
    const iso = body.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
    const dmy = body.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) ?? [];
    proof.check(`${key} CSV: downloads «${download.suggestedFilename()}», dd/MM/yyyy dates, no ISO date`, iso.length === 0 && dmy.length > 0, `${body.split('\n').length} lines, ${dmy.length} dd/MM/yyyy, ISO ${iso.slice(0, 3).join(',') || 0}`);
  };
  const range = `from=${api.range.from}&to=${api.range.to}&fundId=`;
  await visit(ad.page, `/reports?m=finance&r=rs1&${range}`);
  await ad.page.locator('[data-report-view="rs1"]').waitFor();
  const monthLabel = (await ad.page.locator('[data-report-view="rs1"] tbody tr').allInnerTexts()).map((t) => plainText(t).replace(/\s+/g, ' ').trim());
  const monthly = await lib.api('GET', `/api/finance/reports/sponsorships/monthly?from=${api.range.from}&to=${api.range.to}`, admin);
  const cur = monthly.rows.find((x) => x.monthStart === api.currentMonth.monthStart);
  const curRow = monthLabel.at(-1) ?? '';
  proof.check('R-S1: the current month = the dashboard\'s (required, collected for the month); the note shown',
    cur.required === api.currentMonth.required && cur.collectedForMonth === api.currentMonth.collected && (await ad.page.getByText(monthly.note).count()) === 1 && curRow.includes(lib.today().slice(0, 4)),
    `R-S1 ${cur.required}/${cur.collectedForMonth}, dashboard ${api.currentMonth.required}/${api.currentMonth.collected}; UI row «${curRow}»`);
  await proof.step(ad, 'R-S1');
  await csvCheck(ad.page, 'R-S1');
  await visit(ad.page, `/reports?m=finance&r=rs3&${range}`);
  await ad.page.locator('[data-report-view="rs3"]').waitFor();
  const rs3Total = await text(ad.page.locator('ams-metric', { hasText: 'إجمالي المصروف للمستفيدين' } /* RD2: was «للأسر» */));
  proof.check('R-S3: total = paidOutInRange = SQL', amount(rs3Total) === api.paidOutInRange && api.paidOutInRange === rp, `UI «${rs3Total}», API ${api.paidOutInRange}, SQL ${rp}`);
  await proof.step(ad, 'R-S3');
  await csvCheck(ad.page, 'R-S3');
  await visit(ad.page, `/reports?m=finance&r=rs2&month=${today.slice(0, 7)}&fundId=`);
  await ad.page.locator('[data-report-view="rs2"]').waitFor();
  await csvCheck(ad.page, 'R-S2');
  await visit(ad.page, '/reports?m=finance&r=aging&fundId=');
  await ad.page.locator('[data-report-view="aging"]').waitFor();
  const agingHeads = (await ad.page.locator('[data-report-view="aging"] table').nth(1).locator('thead th').allInnerTexts()).map((t) => t.trim());
  // UIA-R: the filters on the bar plus the ones under «+ فلتر».
  await ad.page.click('.rchip__add');
  await ad.page.locator('[data-add]').first().waitFor();
  const agingFilters = await ad.page.getByTestId('report-filters').locator('.rchip__label, [data-add]').allInnerTexts();
  proof.check('R-S4 «الكفالات المتأخرة»: «هاتف الكافل» column, a fund filter', agingHeads.includes('هاتف الكافل') && agingFilters.some((l) => l.includes('الصندوق')), agingHeads.join(' | '));
  await proof.step(ad, 'R-S4');
  await csvCheck(ad.page, 'R-S4');
  await visit(ad.page, '/reports?m=finance&r=spn');
  await ad.page.locator('[data-report-view="spn"]').waitFor();
  const spnHeads = (await ad.page.locator('[data-report-view="spn"] thead th').allInnerTexts()).map((t) => t.trim());
  proof.check('«تقرير الكفالات»: no «رصيد دائن»; «تاريخ البدء» / «تاريخ الانتهاء» / «مفتوحة» per sponsorship', !spnHeads.includes('رصيد دائن') && spnHeads.includes('مفتوحة'), spnHeads.join(' | '));
  await proof.step(ad, 'sponsorships report');
  await ad.context.close();

  // --- 12/13. the KitchenAccountant: no Export, the General fund out of scope ------------------------------------------------
  const ka = ff.users.kitchenaccountant;
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  await lib.api('POST', `/api/employees/${ka.id}/permissions/deny`, admin, { permission: 'Finance.Reports.Export', reason: `KPROOF BS-W5b: no export (lapses) ${tag}`, expiresAt }, [200, 204]);
  const kas = await login(browser, 'KitchenAccountant');
  await visit(kas.page, `/reports?m=finance&r=rs2&month=${today.slice(0, 7)}`);
  await kas.page.locator('[data-report-view="rs2"], ams-empty').first().waitFor({ timeout: 15000 });
  const csvButtons = await kas.page.getByTestId('report-csv').count();
  proof.check('KitchenAccountant without Finance.Reports.Export: no «تصدير CSV»', csvButtons === 0, `buttons ${csvButtons}`);
  await proof.step(kas, 'R-S2 without Export');
  await visit(kas.page, `/reports?m=finance&r=rs1&from=${api.range.from}&to=${api.range.to}&fundId=${GEN}`);
  await kas.page.getByText('غير موجود أو خارج صناديقك').first().waitFor({ timeout: 15000 });
  proof.check('KitchenAccountant asking for the General fund: «غير موجود أو خارج صناديقك» (a 404, never a 403)', (await kas.page.getByText('غير موجود أو خارج صناديقك').count()) > 0, '');
  await proof.step(kas, 'R-S1 out-of-scope fund');
  await visit(kas.page, '/finance/sponsorships');
  await kas.page.getByTestId('sponsorship-dashboard').waitFor();
  await kas.page.waitForLoadState('networkidle');
  await proof.step(kas, 'dashboard (kitchen fund)');
  await kas.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
