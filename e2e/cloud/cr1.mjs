// CR-WEB-1 proof — session and HTTP (WEB-1, WEB-2, WEB-3, WEB-4, WEB-8). Run before the fix (failures expected and
// quoted in PROGRESS) and after it. Env: AMS_WEB_URL, AMS_API_URL, AMS_TEST_PASSWORD (+ admin for the API fixture),
// AMS_CR_DB. Writes only KPROOF-CR1 data (one beneficiary per run); nothing is deleted.
//
// 1  WEB-1 lock path: two pages of one context, the shared access token broken (= expired), both reload at once →
//    exactly one POST /api/auth/refresh, both pages still on their URL after 5 s, 0 refresh tokens revoked by reuse.
// 2  WEB-1 lease path: the same with `navigator.locks` deleted (C-1) → at most one successful refresh, same checks.
// 3  WEB-2: a save whose first try 401s, the refresh works, the retry gets 409 → the user stays, sees the error.
// 4  WEB-3: a POST answered 503 → sent exactly once.
// 5  WEB-4: Ctrl+K search for a name containing «+» → the request carries %2B and the beneficiary is found.
// 6  WEB-8: an expired refresh token in storage → `/home` lands on /login with no 401 burst.
// 7  CW-2 (CR-WEB-FU): an expired access token and /api/auth/refresh answered 429 → the save fails with its error, the
//    user stays signed in (tokens kept, no /login); the route removed, the same save refreshes and works.
// 7c C-1 (CR-WEB-FU-1b): straight after that 429, a second save fails at once with «تعذّر تجديد الجلسة مؤقتًا…» and makes
//    no network call (0 × /refresh, 0 × POST); after the 10 s cooldown the save refreshes once and works.
// 8  CW-4 (CR-WEB-FU-3): two pages of one context; A signs out → B shows the blocking alertdialog «تم تسجيل الخروج أو
//    تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة», focus on «حسنًا», Escape keeps it; «حسنًا» → B on /login.
// 8b C-2: B has a form open; A signs out and signs in as another employee → B shows the notice and sends nothing: 0 B
//    requests (Playwright), and 0 API "Request starting" lines in a quiet window after A settles (AMS_API_LOG).

// SEC-3: RETIRED. Proofs 1, 2, 6, 7, 7c, 8 and 8b drove the token pair in localStorage (`ams.auth.tokens`) and its
// `storage` events; the session is now an HttpOnly cookie plus an access token in memory, shared on the `ams.auth`
// BroadcastChannel. Their successors are the unit specs (token-store, refresh-coordinator, auth.interceptor, idle.service,
// session-changed-notice) and e2e/cloud/sec3w.mjs. Kept for history; it exits at once unless AMS_RUN_RETIRED=1.
if (process.env.AMS_RUN_RETIRED !== '1') {
  console.log(`${new URL(import.meta.url).pathname.split('/').pop()}: retired by SEC-3 - see sec3w.mjs (0 steps, 0 failures)`);
  process.exit(0);
}
import { familyHead, createFamily } from './famlib.mjs';
import { ROLES, WEB_URL, Proof, launch, log, login, signInOnPage } from './login.mjs';
import { must } from './api.mjs';
import { brokenAccessToken, employeeIdOf, sleep, sql1, storedTokens, writeTokens } from './crlib.mjs';
import { readFileSync } from 'node:fs';

const NOTICE_TEXT = 'تم تسجيل الخروج أو تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة';
const apiLogLines = () => {
  try {
    return readFileSync(process.env.AMS_API_LOG ?? '', 'utf8').split(/\r?\n/);
  } catch {
    return null;
  }
};
async function noticeState(page) {
  return page.evaluate(() => {
    const d = document.querySelector('[data-testid="session-changed-notice"]');
    return {
      shown: !!d,
      role: d?.getAttribute('role') ?? null,
      modal: d?.getAttribute('aria-modal') ?? null,
      text: d ? document.getElementById(d.getAttribute('aria-describedby') ?? '')?.textContent?.trim() ?? null : null,
      focus: (document.activeElement?.textContent ?? '').trim(),
      focusInside: !!d && d.contains(document.activeElement),
    };
  });
}

const proof = new Proof('cr1');
const browser = await launch();
const tag = `CR1-${Date.now().toString(36)}`;

async function twoTabRace(label, { noLocks }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  if (noLocks) await context.addInitScript(() => { delete Navigator.prototype.locks; });
  const refreshes = [];
  context.on('response', (res) => {
    if (res.url().includes('/api/auth/refresh') && res.request().method() === 'POST') refreshes.push(res.status());
  });
  const p1 = await context.newPage();
  await p1.goto(`${WEB_URL}/login`);
  await signInOnPage(p1, 'Accountant');
  await p1.goto(`${WEB_URL}/finance`);
  const p2 = await context.newPage();
  await p2.goto(`${WEB_URL}/home`);
  await Promise.all([p1.waitForLoadState('networkidle'), p2.waitForLoadState('networkidle')]);
  if (noLocks) proof.check(`${label}: navigator.locks absent`, await p1.evaluate(() => !('locks' in navigator)), '');
  const urls = [new URL(p1.url()).pathname, new URL(p2.url()).pathname];

  const employeeId = employeeIdOf(ROLES.Accountant);
  const t0 = sql1('select now()');
  const tokens = await storedTokens(p1);
  await writeTokens(p1, { ...tokens, accessToken: brokenAccessToken(tokens.accessToken), accessTokenExpiresAt: new Date(Date.now() - 60000).toISOString() });
  refreshes.length = 0;
  await Promise.all([p1.reload(), p2.reload()]);
  await sleep(5000);

  const after = [new URL(p1.url()).pathname, new URL(p2.url()).pathname];
  const reuse = sql1(`select count(*) from hr.refresh_tokens where "EmployeeId" = '${employeeId}' and "RevokedAt" >= '${t0}' and "ReplacedByTokenId" is null`);
  const ok = refreshes.filter((s) => s === 200).length;
  if (noLocks) proof.check(`${label}: at most one successful refresh`, ok <= 1 && refreshes.length >= 1, `refresh statuses ${JSON.stringify(refreshes)}`);
  else proof.check(`${label}: exactly one POST /api/auth/refresh`, refreshes.length === 1 && ok === 1, `refresh statuses ${JSON.stringify(refreshes)}`);
  proof.check(`${label}: both pages still on their URL after 5 s`, after[0] === urls[0] && after[1] === urls[1], `${urls.join(', ')} → ${after.join(', ')}`);
  proof.check(`${label}: 0 refresh tokens revoked by reuse`, reuse === '0', `psql: select count(*) from hr.refresh_tokens where "EmployeeId" = <accountant> and "RevokedAt" >= <t0> and "ReplacedByTokenId" is null → ${reuse}`);
  const stored = await storedTokens(p2);
  proof.check(`${label}: tokens still stored`, !!stored?.refreshToken, stored ? 'present' : 'cleared');
  await context.close();
}

async function lookupForm(session) {
  await session.page.goto(`${WEB_URL}/settings?s=hr-lookups`);
  await session.page.waitForLoadState('networkidle');
  await session.page.locator('ams-card').filter({ has: session.page.getByRole('button', { name: 'إضافة' }) }).first()
    .getByRole('button', { name: 'إضافة' }).click();
  // FW: «إضافة» opens a floating window (the field and «حفظ» are inside it).
  const card = session.page.locator('[role="dialog"]:has(.qc)').first();
  await card.getByLabel('الاسم بالعربية').fill(`KPROOF-${tag} مسمى`);
  return card;
}

try {
  // ---- 1, 2: WEB-1
  await twoTabRace('WEB-1 lock path', { noLocks: false });
  await twoTabRace('WEB-1 lease path', { noLocks: true });

  // ---- 3: WEB-2 — no write reaches the API: the save's POST is answered by the stub (401, then 409).
  const admin = await login(browser, 'Admin');
  {
    let card = await lookupForm(admin);
    let calls = 0;
    const handler = async (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || req.url().includes('/api/auth/')) return route.fallback();
      calls++;
      if (calls === 1) return route.fulfill({ status: 401, body: '' });
      return route.fulfill({ status: 409, contentType: 'application/problem+json', body: JSON.stringify({ status: 409, title: 'Conflict', code: 'Lookup.NameTaken', detail: 'الاسم مستخدم بالفعل.' }) });
    };
    await admin.page.route('**/api/**', handler);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await sleep(3000);
    const url = new URL(admin.page.url()).pathname;
    const err = (await card.locator('.inline-error').textContent().catch(() => null))?.trim() ?? null;
    const stored = await storedTokens(admin.page);
    proof.check('WEB-2: retried 409 keeps the user on the page', url.startsWith('/settings') && !!stored, `url ${url}, tokens ${stored ? 'present' : 'cleared'}, stub calls ${calls}`);
    proof.check('WEB-2: the error is shown', !!err, `inline error: ${err}`);
    await admin.page.unroute('**/api/**', handler);

    // ---- 4: WEB-3 — a POST answered 503 is sent once.
    if (!url.startsWith('/settings') || !stored) {
      await admin.page.goto(`${WEB_URL}/login`);
      await signInOnPage(admin.page, 'Admin');
    }
    card = await lookupForm(admin);
    let posts = 0;
    const h503 = async (route) => {
      const req = route.request();
      if (req.method() !== 'POST' || req.url().includes('/api/auth/')) return route.fallback();
      posts++;
      return route.fulfill({ status: 503, body: '' });
    };
    await admin.page.route('**/api/**', h503);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await sleep(5000);
    proof.check('WEB-3: a POST 503 is sent exactly once', posts === 1, `POST attempts ${posts}`);
    await admin.page.unroute('**/api/**', h503);
  }

  // ---- 5: WEB-4 — a beneficiary whose name contains «+».
  {
    const statuses = await must('Admin', 'GET', '/api/families/lookups/social-statuses');
    const cases = await must('Admin', 'GET', '/api/families/lookups/case-types');
    const name = `KPROOF-${tag}+سين`;
    await createFamily((m, p, b) => must('Admin', m, p, b), { fullNameAr: name, socialStatusId: statuses[0].id, caseTypeIds: [cases[0].id], head: familyHead(`KPROOF-رب ${tag}`) });
    const page = admin.page;
    await page.goto(`${WEB_URL}/home`);
    await page.waitForLoadState('networkidle');
    let searchUrl = null;
    page.on('request', (r) => { if (r.url().includes('/api/search')) searchUrl = r.url(); });
    await page.keyboard.press('Control+k');
    const q = `${tag}+سين`;
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/search') && decodeURIComponent(r.url()).includes(tag)),
      page.getByRole('combobox').fill(q),
    ]);
    const body = await res.json();
    const hits = body.groups?.flatMap((g) => g.items.map((i) => i.labelAr)) ?? [];
    proof.check('WEB-4: the query carries %2B', /%2B/i.test(searchUrl ?? ''), `request ${searchUrl?.replace(/^.*\/api/, '/api')}`);
    proof.check('WEB-4: the «+» beneficiary is found', hits.includes(name), `hits ${JSON.stringify(hits)}`);
    await page.keyboard.press('Escape');
  }
  await admin.context.close();

  // ---- 6: WEB-8 — an expired refresh token.
  {
    const s = await login(browser, 'Accountant');
    const tokens = await storedTokens(s.page);
    await writeTokens(s.page, { ...tokens, accessToken: brokenAccessToken(tokens.accessToken), refreshTokenExpiresAt: new Date(Date.now() - 60000).toISOString() });
    const from = s.net.length;
    await s.page.goto(`${WEB_URL}/home`);
    await sleep(3000);
    const after = s.net.slice(from);
    const unauthorized = after.filter((c) => c.status === 401 && !c.path.startsWith('/api/auth/'));
    const url = new URL(s.page.url()).pathname;
    proof.check('WEB-8: expired refresh token → /login', url === '/login', `url ${url}`);
    proof.check('WEB-8: no 401 burst', unauthorized.length === 0, `${unauthorized.length} × 401 (${[...new Set(unauthorized.map((c) => c.path.split('?')[0]))].slice(0, 5).join(', ')})`);
    await s.context.close();
  }

  // ---- 7: CW-2 — a 429 on /refresh is not a sign-out.
  {
    const s = await login(browser, 'Admin');
    const card = await lookupForm(s);
    // The expired pair reaches the tab the way another tab's write does: localStorage + a storage event (TokenStore
    // adopts it; same employee, so no reload).
    const tokens = await storedTokens(s.page);
    await writeTokens(s.page, { ...tokens, accessToken: brokenAccessToken(tokens.accessToken), accessTokenExpiresAt: new Date(Date.now() - 60000).toISOString() });
    await s.page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'ams.auth.tokens' })));
    const refreshes = [];
    const h429 = async (route) => {
      refreshes.push(429);
      return route.fulfill({ status: 429, contentType: 'application/problem+json', body: JSON.stringify({ status: 429, title: 'Too Many Requests' }) });
    };
    await s.page.route('**/api/auth/refresh', h429);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await sleep(3000);
    const url = new URL(s.page.url()).pathname;
    const err = (await card.locator('.inline-error').textContent().catch(() => null))?.trim() ?? null;
    const kept = await storedTokens(s.page);
    proof.check('CW-2: /refresh 429 → still signed in', refreshes.length >= 1 && url.startsWith('/settings') && kept?.refreshToken === tokens.refreshToken, `url ${url}, refresh token ${kept?.refreshToken === tokens.refreshToken ? 'kept' : 'changed/cleared'}, stubbed refreshes ${refreshes.length}`);
    proof.check('CW-2: the save shows its error', !!err, `inline error: ${err}`);
    await s.page.unroute('**/api/auth/refresh', h429);

    // 7c: inside the cooldown — no request leaves the tab.
    const during = [];
    const onRequest = (r) => { if (r.url().includes('/api/')) during.push(`${r.method()} ${new URL(r.url()).pathname}`); };
    s.page.on('request', onRequest);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await sleep(1500);
    s.page.off('request', onRequest);
    const err2 = (await card.locator('.inline-error').textContent().catch(() => null))?.trim() ?? null;
    proof.check('C-1: inside the cooldown a save makes no network call', during.length === 0, `requests ${JSON.stringify(during)}`);
    proof.check('C-1: the save shows «تعذّر تجديد الجلسة مؤقتًا…»', err2 === 'تعذّر تجديد الجلسة مؤقتًا — حاول مرة أخرى بعد لحظات', `inline error: ${err2}`);
    await sleep(10_500);

    let refreshStatus = null;
    let saveStatus = null;
    const onResponse = (res) => {
      if (res.url().includes('/api/auth/refresh')) refreshStatus = res.status();
      else if (res.request().method() === 'POST' && res.url().includes('/api/')) saveStatus = res.status();
    };
    s.page.on('response', onResponse);
    await card.getByRole('button', { name: 'حفظ' }).click();
    await sleep(3000);
    s.page.off('response', onResponse);
    const after = await storedTokens(s.page);
    proof.check('CW-2: route removed → the next save refreshes and works', refreshStatus === 200 && saveStatus >= 200 && saveStatus < 300 && after?.refreshToken !== tokens.refreshToken,
      `refresh ${refreshStatus}, save POST ${saveStatus}, refresh token ${after?.refreshToken !== tokens.refreshToken ? 'rotated' : 'unchanged'}`);
    await s.context.close();
  }

  // ---- 8: CW-4 — the other tab signs out.
  {
    const s = await login(browser, 'Admin');
    const b = await s.context.newPage();
    await b.goto(`${WEB_URL}/home`);
    await b.waitForLoadState('networkidle');
    await s.page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await s.page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
    await b.locator('[data-testid="session-changed-notice"]').waitFor({ timeout: 5000 }).catch(() => {});
    await sleep(500);
    const n = await noticeState(b);
    proof.check('CW-4: B shows a modal alertdialog with the notice', n.shown && n.role === 'alertdialog' && n.modal === 'true' && n.text === NOTICE_TEXT, JSON.stringify(n));
    proof.check('CW-4: focus is on «حسنًا»', n.focusInside && n.focus === 'حسنًا', `focus «${n.focus}»`);
    await b.keyboard.press('Escape');
    await sleep(300);
    proof.check('CW-4: Escape does not close it', (await noticeState(b)).shown, '');
    proof.check('CW-4: B did not reload on its own', new URL(b.url()).pathname === '/home', `B url ${new URL(b.url()).pathname}`);
    await Promise.all([b.waitForEvent('load'), b.getByRole('alertdialog').getByRole('button', { name: 'حسنًا' }).click()]);
    await b.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => {});
    proof.check('CW-4: «حسنًا» reloads → B on /login', new URL(b.url()).pathname === '/login', `B url ${new URL(b.url()).pathname}`);
    await s.context.close();
  }

  // ---- 8b: C-2 — the other tab signs in as another employee while B has a form open.
  {
    const s = await login(browser, 'Admin');
    const b = await s.context.newPage();
    const cardB = await lookupForm({ page: b });
    await cardB.getByLabel('الاسم بالعربية').fill(`KPROOF-${tag} لن يُحفظ`);
    const bRequests = [];
    b.on('request', (r) => { if (r.url().includes('/api/')) bRequests.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    const aRequests = [];
    s.page.on('request', (r) => { if (r.url().includes('/api/')) aRequests.push(`${r.method()} ${new URL(r.url()).pathname}`); });
    await s.page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await s.page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
    await signInOnPage(s.page, 'Accountant');
    await s.page.waitForLoadState('networkidle');
    await sleep(2000); // A settles
    const newToken = (await storedTokens(s.page))?.accessToken;
    const logBefore = apiLogLines();
    const aBefore = aRequests.length;
    const bBefore = bRequests.length;
    // The quiet window: B tries to save — a click dispatched on its «حفظ» under the scrim (the interceptor must refuse
    // it locally) — while A is idle. (A key press would hit the notice's own «حسنًا».)
    const nBefore = await noticeState(b);
    await cardB.getByRole('button', { name: 'حفظ' }).dispatchEvent('click');
    await sleep(5000);
    const logAfter = apiLogLines();
    const n = await noticeState(b);
    proof.check('C-2: B shows the notice', nBefore.shown && n.shown && n.text === NOTICE_TEXT, JSON.stringify(n));
    proof.check('C-2: B sent no /api request after the switch (Playwright)', bRequests.length === 0,
      `B requests since its form opened ${JSON.stringify(bRequests)}; A in the window ${aRequests.length - aBefore}`);
    const window = logBefore && logAfter ? logAfter.slice(logBefore.length - 1).filter((l) => /Request starting/.test(l)) : null;
    proof.check('C-2: API log — 0 requests in the quiet window', window !== null && window.length === 0 && aRequests.length === aBefore,
      window === null ? 'AMS_API_LOG not readable' : `"Request starting" lines in the window: ${window.length}${window.length ? ' → ' + window.slice(0, 5).join(' | ') : ''} (log lines ${logBefore.length} → ${logAfter.length}; A requests in the window ${aRequests.length - aBefore})`);
    const stored = await storedTokens(b);
    proof.check('C-2: B left A\'s new pair in storage (never cleared or replaced)', stored?.accessToken === newToken, stored?.accessToken === newToken ? 'unchanged' : 'changed');
    proof.check('C-2: B made no request at all before the reload', bRequests.length === bBefore && bBefore === 0, `${bRequests.length}`);
    await Promise.all([b.waitForEvent('load'), b.getByRole('alertdialog').getByRole('button', { name: 'حسنًا' }).click()]);
    await b.waitForLoadState('networkidle');
    proof.check('C-2: after «حسنًا» B is the new session (no notice)', !(await noticeState(b)).shown, `B url ${new URL(b.url()).pathname}`);
    await s.context.close();
  }
} catch (e) {
  proof.fail(`aborted: ${e.stack ?? e}`);
} finally {
  await browser.close();
  log(`tag ${tag}`);
  proof.finish();
}
