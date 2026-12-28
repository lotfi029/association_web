// RR (roles redesign) live proof. The Admin, HR, the internal auditor, the social researcher and the sponsorship officer, on a
// desktop and a phone, each through the real /login: the menu holds exactly the pages of the role's job; every one of them opens
// tab by tab with no failed call, no GUID and Arabic text only; another job's address does not open; the module settings follow
// their own permission; HR sees the roles and can pick one for an employee (nothing is saved); the auditor meets no button that
// changes data.
//   node e2e/cloud/rr.mjs [Role ...]
import { IA_PAGES, tabAllowed } from '../../src/app/core/nav/ia.ts';
import { must } from './api.mjs';
import { collectNav, expectedNav, failedCalls, latinWords, launch, log, login, Proof, ROLES, settled, tokenClaims, visibleGuids, visit } from './login.mjs';

ROLES.Auditor = 'kproof.auditor@local';
ROLES.BeneficiaryOfficer = 'kproof.beneficiaryofficer@local';
ROLES.SponsorshipOfficer = 'kproof.sponsorshipofficer@local';

/** The menu each job needs, written by hand: the app's own table can't prove itself. `null` = every page. */
const MENU = {
  Admin: null,
  HR: ['hr'],
  Auditor: ['bensup', 'fin', 'hr', 'inv', 'kit', 'root'],
  BeneficiaryOfficer: ['bensup'],
  // «الموردون» for the sponsors; «الإعدادات» of the families for the sponsorship period types only.
  SponsorshipOfficer: ['bensup', 'inv.sups'],
};
/** An address of another job, which must not open. */
const CLOSED = {
  HR: ['/beneficiaries/settings/gov', '/finance/settings?tab=settings', '/inventory/setup?tab=settings', '/settings'],
  Auditor: ['/beneficiaries/settings/gov', '/finance/settings?tab=settings', '/inventory/setup?tab=settings'],
  BeneficiaryOfficer: ['/beneficiaries/settings/gov', '/employees', '/finance/transactions?tab=register', '/settings'],
  SponsorshipOfficer: ['/beneficiaries/settings/gov', '/employees', '/finance/transactions?tab=register', '/settings'],
};
/** A button that changes data starts with one of these words (exports, prints, filters and «+ احفظ عرضًا», a person's own view, do not). */
const CHANGES = /^\+?\s*(إضافة|أضف|تعديل|حذف|حفظ|تسجيل|إنشاء|جديد|إسناد|تعطيل|تفعيل|إلغاء تفعيل|صرف|تحويل|اعتماد|تأكيد|ترحيل|عكس|دمج|رفع|إقفال|إغلاق الحساب|استلام|إرجاع)(\s|$)/;
const VIEWS = { desktop: {}, phone: { viewport: { width: 390, height: 844 }, touch: true } };

const proof = new Proof('rr');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const page = (id) => IA_PAGES.find((p) => p.id === id);
const address = (p, t) => (!t ? p.path : p.tabFromPath ? `${p.path}/${t.id}` : `${p.path}?${p.tabParam}=${t.id}`);

/** The visible, enabled buttons of the page's own area that would change data. A name over a number is a counter tile, a filter. */
const changers = async (pg) => {
  const names = await pg.$$eval('main button, main a[role="button"], main a.ams-btn', (els) =>
    els.filter((e) => e.offsetParent && !e.disabled).map((e) => (e.innerText || e.getAttribute('aria-label') || '').replace(/[\u2066-\u2069]/g, '').trim()));
  return [...new Set(names.filter((n) => CHANGES.test(n) && !/\n\s*[\d,.]+$/.test(n)))];
};

async function walk(s, role, view, name) {
  const { page: pg } = s;
  const { permissions } = await tokenClaims(pg);
  const has = (p) => permissions.includes(p);
  const nav = await collectNav(pg);
  const { home, ...shown } = nav.items;
  const { home: _, ...groups } = expectedNav(permissions);
  if (view === 'desktop') proof.check(`${name}: the menu is what the permissions open`, eq(shown, groups), JSON.stringify(shown));
  else {
    // Up to 900px the modules are the bottom bar, and the menu lists the pages of the chosen one.
    const bar = await pg.$$eval('[data-mod-tab]', (els) => els.map((e) => e.getAttribute('data-mod-tab')));
    proof.check(`${name}: the bar holds the modules the permissions open`, eq([...bar].sort(), Object.keys(groups).filter((g) => g !== 'root').sort()), bar.join(' '));
    proof.check(`${name}: the menu lists the chosen module's pages`, Object.entries(shown).every(([g, ids]) => eq(ids, groups[g])), JSON.stringify(shown));
  }
  const pages = Object.values(groups).flat();
  if (MENU[role]) {
    const partial = MENU[role].filter((m) => m.includes('.')).map((m) => m.split('.'));
    proof.check(`${name}: only the areas of the job`, eq(Object.keys(groups).sort(), MENU[role].map((m) => m.split('.')[0]).sort()) && partial.every(([g, id]) => eq(groups[g], [id])), JSON.stringify(groups));
  } else proof.check(`${name}: every page`, eq([...pages].sort(), IA_PAGES.filter((p) => p.id !== 'home' && !p.unlisted).map((p) => p.id).sort()), pages.join(' '));

  const bad = { address: [], failed: [], guid: [], latin: [], changes: [] };
  let opened = 0;
  for (const id of ['home', ...pages]) {
    const p = page(id);
    const tabs = p.tabs.filter((t) => tabAllowed(t, has));
    for (const t of tabs.length ? tabs : [null]) {
      const to = address(p, t);
      const before = s.net.length;
      const at = await visit(pg, to);
      await settled(pg);
      opened++;
      if (!at.startsWith(p.path)) bad.address.push(`${to} -> ${at}`);
      // The first refresh of an opening may answer 401 only when nobody is signed in; here it is a failure like any other.
      bad.failed.push(...s.net.slice(before).filter((c) => c.status >= 400 && !(c.status === 429 && c.path === '/api/auth/refresh')).map((c) => `${to}: ${c.status} ${c.path}`));
      if ((await visibleGuids(pg)).length) bad.guid.push(to);
      const latin = await latinWords(pg, 'main');
      if (latin.length) bad.latin.push(`${to}: ${latin.join(' ')}`);
      if (role === 'Auditor') bad.changes.push(...(await changers(pg)).map((b) => `${to}: «${b}»`));
    }
  }
  log(`${name}: ${opened} addresses opened`);
  proof.check(`${name}: every page of the menu opens`, bad.address.length === 0, bad.address.join(' | '));
  proof.check(`${name}: no failed call`, bad.failed.length === 0, [...new Set(bad.failed)].join(' | '));
  proof.check(`${name}: no GUID on screen`, bad.guid.length === 0, bad.guid.join(' | '));
  proof.check(`${name}: Arabic text only`, bad.latin.length === 0, bad.latin.join(' | '));
  if (role === 'Auditor') proof.check(`${name}: no button that changes data`, bad.changes.length === 0, bad.changes.join(' | '));

  for (const to of CLOSED[role] ?? []) {
    const url = new URL(to, 'http://x');
    const at = await visit(pg, to);
    const asked = `${url.pathname}${url.search}`;
    proof.check(`${name}: ${to} stays closed`, at !== asked, at);
  }
}

async function hrPicksRole(s, name) {
  const { page: pg } = s;
  await visit(pg, '/employees');
  // HR may not act on a person who holds permissions HR lacks: the first person whose file offers the button.
  const names = pg.locator('[data-testid="employees-table"] a[data-testid^="employee-open-"]');
  await names.first().waitFor();
  const ids = await names.evaluateAll((els) => els.map((e) => new URL(e.href).searchParams.get('open')));
  const assign = pg.locator('[data-testid="emp-assign-role"]');
  let passed = 0;
  for (const id of ids) {
    await visit(pg, `/employees?open=${id}`);
    await pg.getByRole('tab', { name: 'الدخول والأدوار' }).click();
    await settled(pg);
    if (await assign.isVisible()) break;
    // The line at the top, or, before sign-in was ever granted, the one under «الأدوار».
    const why = await pg.locator('[data-testid="employee-record"]').innerText();
    proof.check(`${name}: a file with no button says why`, ['لا تملكها', 'هذا ملفك', 'تُسند بعد منح الدخول'].some((w) => why.includes(w)), why);
    passed += 1;
  }
  log(`${name}: ${passed} people HR may not give a role came first`);
  await assign.click();
  const window = pg.getByRole('dialog', { name: 'إسناد دور' });
  await window.waitFor();
  const select = window.getByLabel('الدور', { exact: true });
  await settled(pg);
  // The first option is «اختر الدور».
  const options = (await select.locator('option').allInnerTexts()).slice(1).map((o) => o.trim());
  // What the API says HR may give: exactly its three default roles (choice 13); a role the association added is the Admin's to give.
  const givable = (await must('HR', 'GET', '/api/roles')).filter((r) => r.mayGive).map((r) => r.nameAr ?? r.name);
  const defaults = ['الموارد البشرية', 'مدير إدارة', 'موظف'];
  proof.check(`${name}: the role list is there, in Arabic, with only the roles HR may give`, options.length > 0 && options.every((o) => defaults.includes(o)) && givable.toSorted().join() === defaults.toSorted().join(), `${options.join('، ')} / the API: ${givable.join('، ')}`);
  const failed = failedCalls(s.net);
  proof.check(`${name}: and no refused call`, failed.length === 0, failed.join(' | '));
  await window.locator('[data-testid="emp-step-back"]').click();
}

const only = process.argv.slice(2).filter((a) => !a.includes('/')); // `stack.sh walk` passes the screenshots' folder
const browser = await launch();
try {
  for (const role of Object.keys(MENU).filter((r) => !only.length || only.includes(r))) {
    for (const [view, options] of Object.entries(VIEWS)) {
      const name = `${role} (${view})`;
      const s = await login(browser, role, options);
      try {
        await walk(s, role, view, name);
        // A session of its own: the closed addresses above may have been refused.
        if (role === 'HR') { s.net.length = 0; await hrPicksRole(s, name); }
      } catch (error) {
        proof.fail(`${name}: aborted: ${error?.message ?? error}`);
      }
      await s.context.close();
    }
  }
} finally {
  await browser.close();
  proof.finish();
}
