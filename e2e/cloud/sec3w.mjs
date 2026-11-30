// SEC-3 (web) live proof — the session lives in an HttpOnly cookie and in memory, never in storage.
// Env: AMS_WEB_URL (the dev server, /api proxied), AMS_TEST_PASSWORD. Writes nothing but sessions.
//
// 1  after sign-in: no token in localStorage or sessionStorage (no key or value holds the access token), the refresh
//    cookie `ams_rt` is HttpOnly, SameSite=Strict, Path /api/auth, and `document.cookie` can't see it;
// 2  a reload stays signed in: the app restores the session with one POST /api/auth/refresh (200) and no /login;
// 3  a new tab of the same browser opens /home signed in (it restores from the cookie);
// 4  signing out in tab A: POST /api/auth/logout, the cookie is gone, tab B shows the blocking «تغيّرت الجلسة» notice;
// 5  a reload after sign-out lands on /login (no cookie, nothing to restore).

import { Proof, WEB_URL, launch, log, login } from './login.mjs';

const proof = new Proof('sec3w');
const browser = await launch();
try {
  const a = await login(browser, 'Admin');
  const token = await a.page.evaluate(() => window.__amsAccessToken());
  const storage = await a.page.evaluate(() => {
    const all = [];
    for (const s of [localStorage, sessionStorage]) {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i);
        all.push([k, s.getItem(k) ?? '']);
      }
    }
    return all;
  });
  const leaked = storage.filter(([k, v]) => /token/i.test(k) || (token && v.includes(token)) || /eyJ[\w-]+\.[\w-]+\./.test(v));
  proof.check('1: no token in localStorage / sessionStorage', !!token && leaked.length === 0, leaked.map(([k]) => k).join(', ') || `${storage.length} keys checked`);
  const cookies = await a.context.cookies();
  const rt = cookies.find((c) => c.name === 'ams_rt');
  proof.check('1: ams_rt is HttpOnly, SameSite=Strict, Path /api/auth', !!rt && rt.httpOnly && rt.sameSite === 'Strict' && rt.path === '/api/auth',
    rt ? `httpOnly ${rt.httpOnly}, sameSite ${rt.sameSite}, path ${rt.path}` : 'missing');
  const visible = await a.page.evaluate(() => document.cookie);
  proof.check('1: document.cookie does not show it', !visible.includes('ams_rt'), visible || '(empty)');

  const refreshes = [];
  a.page.on('response', (r) => {
    if (new URL(r.url()).pathname === '/api/auth/refresh') refreshes.push(r.status());
  });
  const before = new URL(a.page.url()).pathname;
  await a.page.reload();
  await a.page.waitForLoadState('networkidle');
  const after = new URL(a.page.url()).pathname;
  proof.check('2: a reload stays signed in through one refresh', after === before && !after.startsWith('/login') && refreshes.length === 1 && refreshes[0] === 200,
    `${before} → ${after}, refreshes ${JSON.stringify(refreshes)}`);

  const b = await a.context.newPage();
  await b.goto(`${WEB_URL}/home`);
  await b.waitForLoadState('networkidle');
  proof.check('3: a new tab restores the session', !new URL(b.url()).pathname.startsWith('/login'), new URL(b.url()).pathname);

  const [logout] = await Promise.all([
    a.page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/logout'),
    a.page.locator('.sb__signout').first().click(),
  ]);
  await a.page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 });
  const gone = !(await a.context.cookies()).some((c) => c.name === 'ams_rt');
  proof.check('4: sign-out calls /logout and deletes the cookie', (logout.status() === 204 || logout.status() === 200) && gone, `logout ${logout.status()}, cookie ${gone ? 'gone' : 'still set'}`);
  const notice = b.getByTestId('session-changed-notice');
  await notice.waitFor({ timeout: 10000 }).catch(() => undefined);
  proof.check('4: the other tab shows «تغيّرت الجلسة»', await notice.isVisible(), (await notice.isVisible()) ? 'shown' : 'not shown');

  await a.page.goto(`${WEB_URL}/home`);
  await a.page.waitForURL((u) => u.pathname.startsWith('/login'), { timeout: 15000 }).catch(() => undefined);
  proof.check('5: after sign-out a reload lands on /login', new URL(a.page.url()).pathname.startsWith('/login'), new URL(a.page.url()).pathname);
} catch (error) {
  proof.fail(`run: ${error?.message ?? error}`);
} finally {
  await browser.close();
}
log(`sec3w: ${proof.failures.length} failure(s)`);
proof.finish();
process.exit(proof.failures.length ? 1 : 0);
