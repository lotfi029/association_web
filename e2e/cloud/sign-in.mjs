// Sign-in screens live proof (association_docs#73), on desktop and phone:
//   1. Signed out: the panel says what the public read answers (#80), asked without a token, and the name only when that
//      read fails; empty fields and wrong details are said with the fields; the eye; the Caps Lock note; the busy button; the server's sentence for an account that may not sign in.
//   2. Admin and the storekeeper sign in with Enter; the dark panel is nowhere inside the app.
//   3. The change of password, opened by hand: the saved rules are stated before the first try, and the refusal is under
//      them with its field. Signed out, the page stays where it is, reads no rules and states none.
// Only one real wrong sign-in is sent (a user that does not exist, so no account is locked). Every other refusal is
// answered here by the page's own network, and no password is ever changed.
//   node e2e/cloud/sign-in.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { latinDigits } from '../../src/app/util/date.ts';
import { failedCalls, latinWords, launch, log, login, plainText, Proof, retryAfterS, ROLES, readUntil, visit, WEB_URL } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('sign-in');
const USER = 'اسم المستخدم أو البريد الإلكتروني';
const PASSWORD = 'كلمة المرور';
const NEXT = 'كلمة المرور الجديدة';
const REQUIRED = 'هذا الحقل مطلوب.';
const PANEL = '[data-testid="sign-in-panel"]';
const PUBLIC = '**/api/organization/sign-in';
const SYSTEM = 'نظام إدارة الجمعية';
/** As the panel writes it: one line, Latin digits. */
const flat = (t) => latinDigits(plainText(t)).replace(/\s+/g, ' ').trim();
/** What the screen must say for an answer of the public read, piece by piece: an empty field leaves nothing behind. */
const pieces = (a) => [a.line1, a.line2, a.address, a.phone, a.registrationNo && `مشهرة برقم ${a.registrationNo}`].filter(Boolean).map(flat);
/** The band of a phone holds the name only; the rest stands under the form. */
const saysAll = async (page, size, a) => {
  const band = flat(await page.locator(PANEL).innerText());
  const rest = flat(await page.locator(size === 'desktop' ? PANEL : 'main').innerText());
  return { ok: band.startsWith(`${flat(a.name)} ${SYSTEM}`) && pieces(a).every((p) => rest.includes(p)) && (!!a.registrationNo || !rest.includes('مشهرة')), said: `${band} | ${rest}` };
};
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

const field = (page, label) => page.getByLabel(label, { exact: true });
const shot = async (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : undefined);
/** The messages tied to a field, as a screen reader reads them. */
const told = (page, label) =>
  field(page, label).evaluate((el) => (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent.trim()).join(' '));
const refusal = (code, sentence) => ({ status: 400, contentType: 'application/problem+json', body: JSON.stringify({ title: code, status: 400, detail: sentence, errors: { [code]: [sentence] } }) });
/** The hint names every saved rule that is on, none that is off, and no other number. */
const statesRules = (said, r) => {
  const kinds = { 'حرف كبير': r.requireUppercase, 'حرف صغير': r.requireLowercase, 'رقم': r.requireDigit, 'رمز': r.requireSymbol };
  // One and two are said by the noun alone («آخر كلمة مرور»، «آخر كلمتي مرور»).
  const numbers = [r.minLength, r.historyCount].filter((n) => n > 2).join(' ');
  return (
    said.includes('على الأقل') &&
    Object.entries(kinds).every(([word, on]) => said.includes(word) === on) &&
    said.includes('ولا يمكن تكرار آخر') === r.historyCount > 0 &&
    (said.match(/\d+/g) ?? []).join(' ') === numbers
  );
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signedOut(browser, size) {
  const context = await browser.newContext({ viewport: SIZES[size], locale: 'ar-EG' });
  const page = await context.newPage();
  const name = (what) => `${size}: ${what}`;
  const [read] = await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/organization/sign-in')), page.goto(`${WEB_URL}/login`)]);
  proof.check(name('the public read answers without a token'), read.status() === 200 && !read.request().headers()['authorization'], String(read.status()));
  // The browser may drop the body of the page's own read before it is taken, so what is saved is asked for again, also with no token.
  const again = await page.request.get(`${WEB_URL}/api/organization/sign-in`);
  if (again.status() !== 200) throw new Error(`the public read, asked again -> ${again.status()}`);
  const saved = await again.json();
  await page.waitForLoadState('networkidle');
  const real = await saysAll(page, size, saved);
  proof.check(name('the panel says what is saved'), real.ok, real.said);

  // Answers given here: everything set, nothing set, and a read that fails. None reaches the server.
  const answered = async (reply) => {
    await page.route(PUBLIC, (route) => route.fulfill(reply));
    await page.reload();
    await page.locator(PANEL).waitFor();
    await page.waitForLoadState('networkidle');
    await page.unroute(PUBLIC);
    return { all: flat(await page.locator('body').innerText()), band: flat(await page.locator(PANEL).innerText()) };
  };
  const ok = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const full = { name: 'جمعية رواد', line1: 'السطر الأول عن الجمعية.', line2: 'السطر الثاني عن الجمعية.', address: 'المنيا', phone: '0861234567', registrationNo: '2157' };
  await answered(ok(full));
  const every = await saysAll(page, size, full);
  proof.check(name('every field that is set is said'), every.ok, every.said);
  proof.check(name('no side scroll with everything set'), await noSideScroll(page));
  await proof.axe({ page, role: 'signed-out' }, `/login ${size}, everything set`);
  await shot(page, `sign-in-full-${size}`);
  const bare = await answered(ok({ name: 'جمعية رواد', line1: null, line2: null, address: null, phone: null, registrationNo: null }));
  proof.check(name('nothing set: the name and the system only'), bare.band === `جمعية رواد ${SYSTEM}` && !bare.all.includes('مشهرة'), bare.band);
  const failed = await answered({ status: 429, body: '' });
  const quiet = (await page.getByRole('alert').count()) === 0 && new URL(page.url()).pathname === '/login';
  proof.check(name('a failed read: the name and the system only, no error'), failed.band === `جمعية رواد للأعمال الخيرية ${SYSTEM}` && quiet, failed.band);
  const [panel, form] = await Promise.all([page.locator(PANEL).boundingBox(), page.locator('form').boundingBox()]);
  const placed = size === 'desktop' ? panel.x + panel.width <= form.x : panel.y < form.y && panel.height < 220;
  proof.check(name('the panel is beside the form, or a short band above it'), placed, JSON.stringify({ panel, form }));
  proof.check(name('no side scroll'), await noSideScroll(page));
  await proof.axe({ page, role: 'signed-out' }, `/login ${size}`);
  await shot(page, `sign-in-${size}`);

  await field(page, PASSWORD).press('Enter');
  await proof.until(name('empty fields are said with the fields'), async () => (await told(page, USER)) === REQUIRED && (await told(page, PASSWORD)) === REQUIRED);

  await field(page, PASSWORD).fill('kproof');
  await page.getByRole('button', { name: 'إظهار كلمة المرور' }).click();
  await proof.until(name('the eye shows the password'), async () => (await field(page, PASSWORD).getAttribute('type')) === 'text');
  await page.getByRole('button', { name: 'إخفاء كلمة المرور' }).click();
  await proof.until(name('the eye hides it'), async () => (await field(page, PASSWORD).getAttribute('type')) === 'password');

  // A headless browser has no Caps Lock state of its own, so the key says that it is on.
  const caps = (on) => field(page, PASSWORD).evaluate((el, modifierCapsLock) => void el.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true, modifierCapsLock })), on);
  const note = page.getByText('زر الحروف الكبيرة');
  await caps(true);
  await note.waitFor();
  proof.check(name('no Latin word outside a left-to-right part'), (await latinWords(page)).length === 0);
  await caps(false);
  await note.waitFor({ state: 'detached' });

  // One held answer: the button is busy, then the server's own sentence shows.
  let answer;
  const held = new Promise((r) => (answer = r));
  let sent = 0;
  await page.route('**/api/auth/login', async (route) => {
    sent++;
    await held;
    await route.fulfill(refusal('Auth.AccessRevoked', 'لم يعد لهذا الحساب صلاحية الدخول إلى النظام.'));
  });
  await field(page, USER).fill('kproof.nobody');
  await field(page, PASSWORD).press('Enter');
  const busy = page.getByRole('button', { name: 'جارٍ الدخول…' });
  await busy.waitFor();
  proof.check(name('the busy button cannot be pressed'), await busy.isDisabled());
  await field(page, PASSWORD).press('Enter');
  answer();
  await page.getByRole('alert').waitFor();
  const alert = (await page.getByRole('alert').innerText()).trim();
  proof.check(name("the server's sentence shows"), alert === 'لم يعد لهذا الحساب صلاحية الدخول إلى النظام.', alert);
  proof.check(name('a second Enter sent nothing'), sent === 1, String(sent));
  await page.unroute('**/api/auth/login');

  if (size === 'desktop') {
    await field(page, PASSWORD).fill('kproof-wrong');
    // The refusal played above may still stand until the server's own answer replaces it.
    const send = async () => (await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/auth/login')), field(page, PASSWORD).press('Enter')]))[0];
    const answer = await send();
    if (answer.status() === 429) {
      log(`sign-in rate limited; waiting ${retryAfterS(answer)}s`);
      await page.waitForTimeout(retryAfterS(answer) * 1000);
      await send();
    }
    const wrong = await readUntil(async () => (await page.getByRole('alert').allInnerTexts()).join(' ').trim(), (t) => !!t && t !== alert);
    await proof.until('wrong details: one sentence, tied to both fields', async () => !!wrong && wrong !== alert && (await told(page, USER)) === wrong && (await told(page, PASSWORD)) === wrong, () => wrong);
    await proof.axe({ page, role: 'signed-out' }, '/login refused');
    await shot(page, 'sign-in-refused');
  }

  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  const landed = await visit(page, '/change-password');
  proof.check(name('/change-password stays where it is'), landed === '/change-password', landed);
  proof.check(name('/change-password reads no rules and states none'), !asked.includes('/api/auth/password-rules') && (await told(page, NEXT)) === '');
  await context.close();
}

/** `saved`: the rules as the settings page reads them; the first person, who may read them there, returns them for the next. */
async function signedIn(browser, role, size, saved) {
  const s = await login(browser, role, { viewport: SIZES[size] });
  const { page } = s;
  await proof.step(s, `sign in (${size})`, { expectUrl: '/home' });
  proof.check(`${role}: no dark panel inside the app`, (await page.locator(PANEL).count()) === 0);

  await page.route('**/api/auth/change-password', (route) => route.fulfill(refusal('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.')));
  saved ??= await page.evaluate(async () => (await fetch('/api/settings/password-policy', { headers: { Authorization: `Bearer ${await window.__amsAccessToken()}` } })).json());
  await visit(page, '/change-password');
  proof.check(`${role}: the change of password has the panel`, await page.locator(PANEL).isVisible());
  const rules = await readUntil(() => told(page, NEXT));
  proof.check(`${role}: it states the saved rules before the first try (${size})`, statesRules(rules, saved), `${rules} | ${JSON.stringify(saved)}`);
  proof.check(`${role}: no failed call`, failedCalls(s.net).length === 0, failedCalls(s.net).join(', '));
  proof.check(`${role}: no side scroll (${size})`, await noSideScroll(page));
  await field(page, 'كلمة المرور الحالية').fill('kproof');
  await field(page, NEXT).fill('kproof');
  await field(page, NEXT).press('Enter');
  await page.getByText('يجب أن تحتوي كلمة المرور على رقم.').waitFor();
  await proof.until(`${role}: the refusal is with the new password, under the rules`, async () => (await told(page, NEXT)) === `${rules} يجب أن تحتوي كلمة المرور على رقم.`);
  await proof.axe(s, `/change-password ${size}`);
  await shot(page, `change-password-${size}`);
  await s.context.close();
  return saved;
}

const browser = await launch();
try {
  log(`as ${ROLES.Admin} and ${ROLES.Storekeeper}`);
  for (const size of Object.keys(SIZES)) await signedOut(browser, size);
  const saved = await signedIn(browser, 'Admin', 'desktop');
  await signedIn(browser, 'Storekeeper', 'phone', saved);
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
