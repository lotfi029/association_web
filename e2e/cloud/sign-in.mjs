// Sign-in screens live proof (association_docs#73), on desktop and phone:
//   1. Signed out: the panel says whose system this is and nothing more; empty fields and wrong details are said with the
//      fields; the eye; the Caps Lock note; the busy button; the server's sentence for an account that may not sign in.
//   2. Admin and the storekeeper sign in with Enter; the dark panel is nowhere inside the app.
//   3. The forced change of password, opened by hand: no rules stated, the refusal with its field.
// Only one real wrong sign-in is sent (a user that does not exist, so no account is locked). Every other refusal is
// answered here by the page's own network, and no password is ever changed.
//   node e2e/cloud/sign-in.mjs [shots dir]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { latinWords, launch, log, login, Proof, ROLES, visit, WEB_URL } from './login.mjs';

const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const proof = new Proof('sign-in');
const USER = 'اسم المستخدم أو البريد الإلكتروني';
const PASSWORD = 'كلمة المرور';
const REQUIRED = 'هذا الحقل مطلوب.';
const PANEL = '[data-testid="sign-in-panel"]';
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

const field = (page, label) => page.getByLabel(label, { exact: true });
const shot = async (page, name) => (shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : undefined);
/** The messages tied to a field, as a screen reader reads them. */
const told = (page, label) =>
  field(page, label).evaluate((el) => (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent.trim()).join(' '));
const refusal = (code, sentence) => ({ status: 400, contentType: 'application/problem+json', body: JSON.stringify({ title: code, status: 400, detail: sentence, errors: { [code]: [sentence] } }) });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function signedOut(browser, size) {
  const context = await browser.newContext({ viewport: SIZES[size], locale: 'ar-EG' });
  const page = await context.newPage();
  const name = (what) => `${size}: ${what}`;
  await page.goto(`${WEB_URL}/login`);
  await page.locator(PANEL).waitFor();
  const said = (await page.locator(PANEL).innerText()).replace(/\s+/g, ' ').trim();
  proof.check(name('the panel says the name and the system only'), said === 'رواد للأعمال الخيرية نظام إدارة الجمعية', said);
  const [panel, form] = await Promise.all([page.locator(PANEL).boundingBox(), page.locator('form').boundingBox()]);
  const placed = size === 'desktop' ? panel.x + panel.width <= form.x : panel.y < form.y && panel.height < 220;
  proof.check(name('the panel is beside the form, or a short band above it'), placed, JSON.stringify({ panel, form }));
  proof.check(name('no side scroll'), await noSideScroll(page));
  await proof.axe({ page, role: 'signed-out' }, `/login ${size}`);
  await shot(page, `sign-in-${size}`);

  await field(page, PASSWORD).press('Enter');
  proof.check(name('empty fields are said with the fields'), (await told(page, USER)) === REQUIRED && (await told(page, PASSWORD)) === REQUIRED);

  await field(page, PASSWORD).fill('kproof');
  await page.getByRole('button', { name: 'إظهار كلمة المرور' }).click();
  proof.check(name('the eye shows the password'), (await field(page, PASSWORD).getAttribute('type')) === 'text');
  await page.getByRole('button', { name: 'إخفاء كلمة المرور' }).click();
  proof.check(name('the eye hides it'), (await field(page, PASSWORD).getAttribute('type')) === 'password');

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
    await field(page, PASSWORD).press('Enter');
    await page.getByRole('alert').waitFor();
    const wrong = (await page.getByRole('alert').innerText()).trim();
    proof.check('wrong details: one sentence, tied to both fields', !!wrong && (await told(page, USER)) === wrong && (await told(page, PASSWORD)) === wrong, wrong);
    await proof.axe({ page, role: 'signed-out' }, '/login refused');
    await shot(page, 'sign-in-refused');
  }
  await context.close();
}

async function signedIn(browser, role, size) {
  const s = await login(browser, role, { viewport: SIZES[size] });
  const { page } = s;
  await proof.step(s, `sign in (${size})`, { expectUrl: '/home' });
  proof.check(`${role}: no dark panel inside the app`, (await page.locator(PANEL).count()) === 0);

  await page.route('**/api/auth/change-password', (route) => route.fulfill(refusal('Auth.PasswordRequiresDigit', 'يجب أن تحتوي كلمة المرور على رقم.')));
  await visit(page, '/change-password');
  proof.check(`${role}: the change of password has the panel`, await page.locator(PANEL).isVisible());
  proof.check(`${role}: it states no rules`, (await told(page, 'كلمة المرور الجديدة')) === '');
  proof.check(`${role}: no side scroll (${size})`, await noSideScroll(page));
  await field(page, 'كلمة المرور الحالية').fill('kproof');
  await field(page, 'كلمة المرور الجديدة').fill('kproof');
  await field(page, 'كلمة المرور الجديدة').press('Enter');
  await page.getByText('يجب أن تحتوي كلمة المرور على رقم.').waitFor();
  proof.check(`${role}: the refusal is with the new password`, (await told(page, 'كلمة المرور الجديدة')) === 'يجب أن تحتوي كلمة المرور على رقم.');
  await proof.axe(s, `/change-password ${size}`);
  await shot(page, `change-password-${size}`);
  await s.context.close();
}

const browser = await launch();
try {
  log(`as ${ROLES.Admin} and ${ROLES.Storekeeper}`);
  for (const size of Object.keys(SIZES)) await signedOut(browser, size);
  await signedIn(browser, 'Admin', 'desktop');
  await signedIn(browser, 'Storekeeper', 'phone');
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  proof.finish();
}
