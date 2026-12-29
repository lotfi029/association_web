// BS-W0b live proof (English names removed): as Admin, through the real screens, create one row of each simple master type
// and edit (open → «تعديل» → «حفظ») one existing row of each drawer type; every POST/PUT body the web sends is recorded
// and must carry no English-name key (nameEn, fullNameEn, firstNameEn, lastNameEn, labelEn), and every form is Arabic
// only (latinWords). Against the API in data/reference/bs-baseline.ts (ben-sponsor-changes @ 7f2cadd).
// Test data: KPROOF- names/codes (CLAUDE.md), Arabic typed by Playwright (UTF-8), never deleted (BR-007).
import { launch, latinWords, log, login, Proof, visit } from './login.mjs';

const EN_KEY = /"(nameEn|NameEn|fullNameEn|firstNameEn|lastNameEn|labelEn)"\s*:/;
const ALLOW = ['Bank', 'test', 'login', 'product', 'donor', 'data', 'association', 'stock', 'suite', 'position'];
const tag = `BS0B${Date.now().toString(36).slice(-4).toUpperCase()}`;
const proof = new Proof('bsw0b');
const browser = await launch();

const vis = (loc) => loc.locator('visible=true').first();

try {
  const s = await login(browser, 'Admin');
  const writes = [];
  s.page.on('request', (req) => {
    const m = req.method();
    if ((m === 'POST' || m === 'PUT') && new URL(req.url()).pathname.startsWith('/api/') && !req.url().includes('/api/auth/')) {
      writes.push({ method: m, path: new URL(req.url()).pathname, body: req.postData() ?? '' });
    }
  });
  const statusOf = new Map();
  s.page.on('response', (res) => {
    const m = res.request().method();
    if (m === 'POST' || m === 'PUT') statusOf.set(res.request(), res.status());
  });

  /** Waits for the next POST/PUT to `pathPart` triggered by `action`; returns its status. */
  const write = async (label, pathPart, action) => {
    const [res] = await Promise.all([
      s.page.waitForResponse((r) => ['POST', 'PUT'].includes(r.request().method()) && new URL(r.url()).pathname.includes(pathPart), { timeout: 15000 }),
      action(),
    ]);
    const body = res.request().postData() ?? '';
    const ok = res.status() < 300;
    proof.check(`${label}: ${res.request().method()} ${new URL(res.url()).pathname} → ${res.status()}, no English-name key`, ok && !EN_KEY.test(body), body.slice(0, 160));
    await s.page.waitForLoadState('networkidle');
    return res.status();
  };
  const arabicOnly = async (label) => {
    const words = await latinWords(s.page, 'body', { allow: ALLOW });
    proof.check(`Arabic-only: ${label}`, words.length === 0, words.join(', ') || 'none');
  };

  // --- creates ---------------------------------------------------------------------------------------------------------------
  await visit(s.page, '/departments');
  await vis(s.page.getByRole('button', { name: 'قسم جديد' })).click();
  await vis(s.page.getByLabel('الرمز')).fill(`KPR-${tag}`);
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-قسم ${tag}`);
  await arabicOnly('department create form');
  await write('department create', '/api/departments', () => vis(s.page.getByRole('button', { name: 'حفظ' })).click());
  await proof.step(s, 'department created');

  await visit(s.page, '/settings?s=hr-lookups');
  await vis(s.page.getByRole('button', { name: 'إضافة' })).click();
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-مسمى ${tag}`);
  await arabicOnly('job title create form');
  await write('job title create', '/api/', () => vis(s.page.getByRole('button', { name: 'حفظ' })).click());
  await proof.step(s, 'job title created');

  // RD2-R4: both lookups are sections of «إعدادات الوحدة», each with its own create button («نوع حالة جديد») and a side window.
  await visit(s.page, '/beneficiaries/settings/social');
  await s.page.getByTestId('ben-settings-add-social').click();
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-حالة ${tag}`);
  await write('social status create', '/api/social-statuses', () => vis(s.page.getByTestId('dialog-save')).click());
  await visit(s.page, '/beneficiaries/settings/ct');
  await s.page.getByTestId('ben-settings-add-ct').click();
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-نوع ${tag}`);
  await write('case type create', '/api/case-types', () => vis(s.page.getByTestId('dialog-save')).click());
  await arabicOnly('beneficiary lookups');
  await proof.step(s, 'social status + case type created');

  // INV3-W: contribution kinds have no V3 route (removed; `/settings?s=contribution-kinds` lands on the inventory
  // settings), so that create is gone. The V3 inventory master in its place is an item group («قسم جديد», «الأصناف» →
  // «الأقسام»), which keeps the same number of creates and the same check on its POST body.
  await visit(s.page, '/inventory/items?tab=groups');
  await vis(s.page.getByRole('button', { name: 'قسم جديد' })).click();
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-قسم أصناف ${tag}`);
  await arabicOnly('item group create form');
  await write('item group create', '/api/inventory/item-groups', () => vis(s.page.getByRole('button', { name: 'حفظ' })).click());
  await proof.step(s, 'item group created');

  await visit(s.page, '/settings?s=funds');
  await vis(s.page.getByRole('button', { name: 'صندوق جديد' })).click();
  await vis(s.page.getByLabel('الكود')).fill(`KPR-${tag}`);
  await vis(s.page.getByLabel('الاسم', { exact: true })).fill(`KPROOF-صندوق ${tag}`);
  await arabicOnly('fund create form');
  await write('fund create', '/api/finance/funds', () => vis(s.page.getByRole('button', { name: 'إنشاء الصندوق' })).click());
  await proof.step(s, 'fund created');

  await visit(s.page, '/kitchen/setup?tab=kitchens');
  await vis(s.page.getByRole('button', { name: 'مطبخ جديد' })).click();
  await vis(s.page.getByLabel('الاسم بالعربية')).fill(`KPROOF-مطبخ ${tag}`);
  await arabicOnly('kitchen create form');
  await write('kitchen create', '/api/kitchens', () => vis(s.page.getByRole('button', { name: 'حفظ' })).click());
  await proof.step(s, 'kitchen created');

  // --- edits through the drawers (save unchanged: the PUT resends the row as loaded) ------------------------------------------
  const EDITS = [
    ['employee', '/employees', '/api/employees'],
    ['warehouse', '/settings?s=warehouses', '/api/inventory/warehouses'],
    ['supplier', '/suppliers', '/api/suppliers'],
    // INV3-W: products are V3 items, edited on their own page (below), not in a drawer.
    ['meal', '/kitchen/recipes', '/api/meals'],
    // The beneficiary form is proved in bsw2: until BS-W2 it still sends caseTypeId, which the API refuses (BS-A2).
    ['kitchen', '/kitchen/setup?tab=kitchens', '/api/kitchens'],
  ];
  for (const [name, path, api] of EDITS) {
    await visit(s.page, path);
    const row = s.page.locator('tr.ams-table-row').first();
    if (!(await row.count())) {
      proof.fail(`${name}: no row on ${path}`);
      continue;
    }
    await row.click();
    const edit = vis(s.page.getByRole('button', { name: 'تعديل', exact: true }));
    await edit.waitFor({ timeout: 10000 });
    await edit.click();
    await arabicOnly(`${name} edit form`);
    await write(`${name} edit`, api, () => vis(s.page.getByRole('button', { name: 'حفظ', exact: true })).click());
    await proof.step(s, `${name} edited`);
    await s.page.keyboard.press('Escape').catch(() => {});
  }

  // INV3-W: an item is edited on `/inventory/items/:id` («البيانات» → «تعديل», a side window), so the edit
  // changes the description of the KPROOF-INV3 oil item (inv3-seed) and saves it: PUT /api/inventory/items/{id}.
  {
    const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
    const token = await loginAdmin();
    const r = await fetch(`${API_URL}/api/inventory/items?search=${encodeURIComponent('KPROOF-INV3 زيت')}&includeInactive=true`, { headers: { Authorization: `Bearer ${token}` } });
    const item = (await r.json()).find?.((i) => i.code === 'KPROOF-INV3-OIL');
    if (!item) proof.fail('item: KPROOF-INV3-OIL not found (run node e2e/cloud/inv3-seed.mjs)');
    else {
      await visit(s.page, `/inventory/items/${item.id}?section=data`);
      await s.page.getByTestId('item-edit').locator('button').click();
      const form = s.page.getByTestId('item-edit-dialog');
      await form.getByLabel('الوصف (اختياري)').fill(`KPROOF-INV3 وصف ${tag}`);
      await arabicOnly('item edit form');
      await write('item edit', '/api/inventory/items', () => form.getByTestId('dialog-save').locator('button').click());
      await proof.step(s, 'item edited');
    }
  }

  const withEn = writes.filter((w) => EN_KEY.test(w.body));
  proof.check(`all ${writes.length} POST/PUT bodies carry no English-name key`, withEn.length === 0 && writes.length >= 13, withEn.map((w) => `${w.method} ${w.path}`).join(', ') || 'none');
  await s.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`tag ${tag}`);
  proof.finish();
}
