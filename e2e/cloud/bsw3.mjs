// BS-W3 live proof (beneficiary attachments, BS-A3), against the API in data/reference/bs-baseline.ts (7f2cadd):
// 1. InventoryManager, the profile's «المرفقات» tab: a png and a pdf (an Arabic file name) are uploaded through the UI with
//    Arabic titles; while an upload runs the form reads «جارٍ الرفع» and is disabled; the thumbnail is a `blob:` URL; the
//    lightbox is a modal dialog, Escape closes it and focus returns to its thumbnail; «تنزيل» saves the exact Arabic name
//    and the same bytes (W-R4);
// 2. an .exe and an 11 MB png are refused client-side with no request; a «.pdf» holding MZ bytes reaches the API → 400 in
//    Arabic (the content check);
// 3. remove → the confirm dialog → «رجوع» keeps it (no DELETE) → «حذف» → 204 and the psql row is gone (BR-007 exception #2);
// 4. 12 more images (through the API) on a short viewport: ≤ 4 thumbnails in flight, none fetched while off screen, the rest
//    after a scroll; leaving the page revokes every object URL it created (W-R3);
// 5. the Storekeeper (View only) sees the list and no upload or remove, with 0 × 403.
// Test data: KPROOF- names; files generated here (UTF-8 names), Arabic typed by Playwright; the only deletes are the
// approved attachment removes on this proof's own KPROOF beneficiary.
import { familyHead, createFamily } from './famlib.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { launch, latinWords, log, login, plainText, Proof, visit } from './login.mjs';

const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const proof = new Proof('bsw3');
const token = await loginAdmin();
const api = async (method, path, body) => {
  const r = await fetch(API_URL + path, {
    method,
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json; charset=utf-8' }) },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const psql = (sql) =>
  execFileSync('psql', ['-h', 'localhost', '-p', process.env.AMS_PG_PORT ?? '5544', '-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-c', sql], {
    env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
    encoding: 'utf8',
  }).trim();
const tag = `BS3${Date.now().toString(36).slice(-4).toUpperCase()}`;

// --- files (generated, UTF-8 names) -----------------------------------------------------------------------------------------
function png(w, h, [r, g, b]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const dir = join(tmpdir(), `bsw3-${tag}`);
mkdirSync(dir, { recursive: true });
const files = {
  png: join(dir, `هوية ${tag}.png`),
  pdf: join(dir, `شهادة ميلاد ${tag}.pdf`),
  exe: join(dir, 'setup.exe'),
  big: join(dir, 'كبير.png'),
  fake: join(dir, `مزيف ${tag}.pdf`),
};
// 64x48 pixels plus 5 MB after IEND (browsers ignore it): an upload long enough to watch under throttling.
writeFileSync(files.png, Buffer.concat([png(64, 48, [30, 120, 200]), Buffer.alloc(5 * 1024 * 1024)]));
const pdfBytes = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF ${tag}\n`);
writeFileSync(files.pdf, pdfBytes);
writeFileSync(files.exe, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]));
writeFileSync(files.big, Buffer.concat([png(4, 4, [0, 0, 0]), Buffer.alloc(11 * 1024 * 1024)]));
writeFileSync(files.fake, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300)]));
// Playwright's path form never fires `change` for a non-ASCII path in this Chromium: the file goes in as a buffer with its
// real (Arabic) name instead — the same File the user's picker produces.
const MIME = { png: 'image/png', pdf: 'application/pdf', exe: 'application/octet-stream' };
const asFile = (path) => ({ name: basename(path), mimeType: MIME[path.split('.').pop()] ?? 'application/octet-stream', buffer: readFileSync(path) });

// --- data: a KPROOF beneficiary ---------------------------------------------------------------------------------------------
const statuses = await api('GET', '/api/families/lookups/social-statuses');
const caseTypes = await api('GET', '/api/families/lookups/case-types');
const { id: familyId } = await createFamily(api, {
  fullNameAr: `KPROOF-مستفيد مرفقات ${tag}`,
  socialStatusId: statuses.find((s) => s.isActive).id,
  caseTypeIds: [caseTypes.find((c) => c.isActive).id],
  notes: 'KPROOF BS-W3',
  head: familyHead(`KPROOF-رب مرفقات ${tag}`),
});
const attachmentCount = () => Number(psql(`select count(*) from ben."Attachments" where "FamilyId" = '${familyId}'`));

const browser = await launch();
try {
  // --- 1. upload, thumbnail, lightbox, download ----------------------------------------------------------------------------
  const im = await login(browser, 'InventoryManager');
  const posts = [];
  im.page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(`/api/families/${familyId}/attachments`)) posts.push(r.url());
  });
  await visit(im.page, `/families/${familyId}`);
  await im.page.getByRole('tab', { name: 'المرفقات' }).click();
  const tab = im.page.getByTestId('beneficiary-attachments');
  await tab.waitFor();
  const upload = im.page.getByTestId('att-upload');
  const fileInput = upload.locator('input[type="file"]');
  // RD2: choosing a file opens the dialog `att-upload-dialog` (title «عنوان المرفق», save «رفع المرفق»); the inline title
  // field and button are gone.
  const upDlg = im.page.getByTestId('att-upload-dialog');
  const titleInput = upDlg.getByLabel('عنوان المرفق');
  const uploadButton = upDlg.getByTestId('dialog-save').locator('button');

  // Throttled upload (CDP, ~1 MB/s up): the busy state and the progress are observable on a real request.
  const cdp = await im.context.newCDPSession(im.page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: 1024 * 1024 });
  await fileInput.setInputFiles(asFile(files.png));
  await titleInput.fill(`KPROOF-صورة الهوية ${tag}`);
  const busy = { texts: new Set(), samples: 0, titleDisabled: false, dropDisabled: false, buttonDisabled: false };
  const [pngRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${familyId}/attachments`), { timeout: 60000 }),
    (async () => {
      await uploadButton.click();
      // RD2: the dialog keeps its «رفع المرفق» label while busy (no «جارٍ الرفع…» text without upload progress); the busy
      // state is read from the disabled save button.
      for (let i = 0; i < 12; i++) {
        await im.page.waitForTimeout(250);
        if (!(await upDlg.count()) || !(await uploadButton.isDisabled())) break;
        busy.texts.add(plainText(await uploadButton.innerText()).replace(/\s+/g, ' ').trim());
        busy.samples++;
        busy.titleDisabled ||= await titleInput.isDisabled();
        busy.dropDisabled ||= (await upload.locator('.ams-file-drop--disabled').count()) === 1;
        busy.buttonDisabled ||= await uploadButton.isDisabled();
      }
    })(),
  ]);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const texts = [...busy.texts];
  // The app's HttpClient runs on Angular's default fetch backend, which reports no upload progress: «جارٍ الرفع…», no %.
  proof.check(
    'while uploading (5 MB at ~1 MB/s): the title, the file drop and the «رفع المرفق» button disabled (one upload at a time)',
    busy.samples >= 2 && busy.titleDisabled && busy.dropDisabled && busy.buttonDisabled,
    `«${texts.join(' / ')}» over ${busy.samples} samples (${busy.samples * 250} ms+); disabled title ${busy.titleDisabled}, drop ${busy.dropDisabled}, button ${busy.buttonDisabled}`,
  );
  proof.check('png upload → 200 {id}, multipart title + file', pngRes.status() === 200 && (pngRes.request().headers()['content-type'] ?? '').startsWith('multipart/form-data'), `${pngRes.status()} ${(pngRes.request().headers()['content-type'] ?? '').slice(0, 30)}`);
  const thumb = tab.locator('.att__thumb img').first();
  await thumb.waitFor({ timeout: 10000 });
  const src = await thumb.getAttribute('src');
  const natural = await thumb.evaluate((img) => `${img.naturalWidth}x${img.naturalHeight}`);
  proof.check('the thumbnail is an authenticated blob: URL that decodes (64x48)', src.startsWith('blob:') && natural === '64x48', `${src.slice(0, 30)}… ${natural}`);

  await upDlg.waitFor({ state: 'detached', timeout: 10000 });
  await fileInput.setInputFiles(asFile(files.pdf));
  await titleInput.fill(`KPROOF-شهادة الميلاد ${tag}`);
  const [pdfRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${familyId}/attachments`)),
    uploadButton.click(),
  ]);
  await im.page.waitForLoadState('networkidle');
  const fileRow = tab.getByTestId('att-files').locator('li').filter({ hasText: `KPROOF-شهادة الميلاد ${tag}` });
  await fileRow.waitFor();
  const rowText = plainText(await fileRow.innerText()).replace(/\s+/g, ' ');
  proof.check('pdf upload → 200; a file row: «PDF» badge, title, the Arabic file name, size, uploader name, dd/mm/yyyy HH:mm', pdfRes.status() === 200 && rowText.includes('PDF') && rowText.includes(`شهادة ميلاد ${tag}.pdf`) && /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(rowText) && !rowText.includes('—'), rowText);
  const countText = plainText(await tab.getByTestId('att-count').innerText());
  proof.check('the counter reads «2 / 50»', countText.includes('2 / 50'), countText);

  const [download] = await Promise.all([im.page.waitForEvent('download'), fileRow.getByRole('button', { name: /تنزيل/ }).click()]);
  const savedPath = join(dir, 'downloaded.pdf');
  await download.saveAs(savedPath);
  proof.check('«تنزيل» saves the exact Arabic name (filename*) and the same bytes', download.suggestedFilename() === `شهادة ميلاد ${tag}.pdf` && Buffer.compare(readFileSync(savedPath), pdfBytes) === 0, `«${download.suggestedFilename()}», ${readFileSync(savedPath).length} bytes`);

  const thumbButton = tab.locator('.att__thumb button').first();
  await thumbButton.click();
  const lightbox = im.page.getByTestId('att-lightbox').getByTestId('drawer-window');
  await lightbox.waitFor();
  await lightbox.locator('.att-picture img').waitFor();
  const lbSrc = await lightbox.locator('.att-picture img').getAttribute('src');
  const focusInside = await lightbox.evaluate((el) => el.contains(document.activeElement));
  const named = await lightbox.evaluate((el) => document.getElementById(el.getAttribute('aria-labelledby'))?.textContent);
  proof.check('lightbox: a modal dialog named by the title, focus inside, the cached blob reused', (await lightbox.getAttribute('aria-modal')) === 'true' && named === `KPROOF-صورة الهوية ${tag}` && focusInside && lbSrc === src, `named «${named}», focus inside ${focusInside}, same blob ${lbSrc === src}`);
  await proof.step(im, 'lightbox open');
  await im.page.keyboard.press('Escape');
  await lightbox.waitFor({ state: 'detached' });
  await im.page.waitForTimeout(200);
  const backOnThumb = await thumbButton.evaluate((el) => document.activeElement === el);
  const stillOnProfile = new URL(im.page.url()).pathname.startsWith(`/beneficiaries/${familyId}`);
  proof.check('Escape closes the lightbox only (the page stays), focus back on its thumbnail', backOnThumb && stillOnProfile, `focus on thumb ${backOnThumb}, page ${new URL(im.page.url()).pathname}`);
  const words = await latinWords(im.page, '[data-testid="beneficiary-attachments"]', { allow: [tag] });
  proof.check('attachments tab: Arabic only (file names and the type badges are data / dir=ltr)', words.length === 0, words.join(', ') || 'none');

  // --- 2. refused client-side, and by the API's content check -------------------------------------------------------------
  const before = posts.length;
  await fileInput.setInputFiles(asFile(files.exe));
  const exeError = plainText(await upload.locator('.ams-file-drop__error').innerText());
  await fileInput.setInputFiles(asFile(files.big));
  const bigError = plainText(await upload.locator('.ams-file-drop__error').innerText());
  proof.check('an .exe and an 11 MB png are refused client-side, no request', posts.length === before && exeError.includes('امتداد الملف غير مسموح به') && bigError.includes('10 ميجابايت') && (await upDlg.count()) === 0, `«${exeError.replace(/\s+/g, ' ')}» / «${bigError}», POSTs +${posts.length - before}`);
  await fileInput.setInputFiles(asFile(files.fake));
  await titleInput.fill(`KPROOF-مزيف ${tag}`);
  const [fakeRes] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/api/families/${familyId}/attachments`)),
    uploadButton.click(),
  ]);
  const fakeBody = await fakeRes.json();
  const fakeText = plainText(await im.page.getByTestId('att-upload-error').innerText());
  proof.check('a «.pdf» holding MZ bytes → 400 AttachmentContentMismatch, the server Arabic shown, nothing stored', fakeRes.status() === 400 && fakeBody.title === 'Beneficiary.AttachmentContentMismatch' && fakeText === fakeBody.detail && attachmentCount() === 2, `${fakeRes.status()} ${fakeBody.title} «${fakeText}»; psql rows ${attachmentCount()}`);
  await proof.step(im, 'uploads + refusals');
  await upDlg.getByTestId('dialog-cancel').locator('button').click();
  await im.page.waitForTimeout(300);
  if (await im.page.getByTestId('dialog-discard').count()) await im.page.getByTestId('dialog-discard').getByRole('button', { name: 'تجاهل' }).click();
  await upDlg.waitFor({ state: 'detached', timeout: 5000 });

  // --- 3. remove through the confirm dialog ------------------------------------------------------------------------------
  const deletes = [];
  im.page.on('request', (r) => {
    if (r.method() === 'DELETE') deletes.push(r.url());
  });
  const pdfId = psql(`select "Id" from ben."Attachments" where "FamilyId" = '${familyId}' and "Title" = 'KPROOF-شهادة الميلاد ${tag}'`);
  await fileRow.getByRole('button', { name: /^حذف/ }).click();
  const dialog = im.page.getByRole('dialog', { name: 'حذف المرفق' });
  await dialog.waitFor();
  const desc = plainText(await dialog.locator('p').innerText());
  await dialog.getByRole('button', { name: 'رجوع' }).click();
  await dialog.waitFor({ state: 'detached' });
  proof.check('«حذف» → the confirm dialog names it; «رجوع» keeps it, no DELETE', deletes.length === 0 && desc.includes(`KPROOF-شهادة الميلاد ${tag}`) && attachmentCount() === 2, `«${desc}»`);
  await fileRow.getByRole('button', { name: /^حذف/ }).click();
  await dialog.waitFor();
  const [del] = await Promise.all([
    im.page.waitForResponse((r) => r.request().method() === 'DELETE'),
    dialog.getByRole('button', { name: 'حذف', exact: true }).click(),
  ]);
  await dialog.waitFor({ state: 'detached' });
  await fileRow.waitFor({ state: 'detached' });
  const gone = psql(`select count(*) from ben."Attachments" where "Id" = '${pdfId}'`);
  proof.check('«حذف» → DELETE 204, the row leaves the list and psql (BR-007 exception #2)', del.status() === 204 && gone === '0' && del.url().endsWith(pdfId), `${del.status()}, psql rows for it: ${gone}, total ${attachmentCount()}`);
  await proof.step(im, 'attachment removed');
  await im.context.close();

  // --- 4. 12 images: lazy, ≤ 4 in flight, every object URL revoked --------------------------------------------------------
  for (let i = 1; i <= 12; i++) {
    const form = new FormData();
    form.append('title', `KPROOF-صورة ${i} ${tag}`);
    form.append('file', new Blob([png(48, 36, [(i * 20) % 255, 90, 160])], { type: 'image/png' }), `صورة ${i}.png`);
    await api('POST', `/api/families/${familyId}/attachments`, form);
  }
  const lazy = await login(browser, 'InventoryManager', { viewport: { width: 1280, height: 480 } });
  await lazy.context.addInitScript(() => {
    const created = [];
    const revoked = [];
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => {
      const u = create(b);
      created.push(u);
      return u;
    };
    URL.revokeObjectURL = (u) => {
      revoked.push(u);
      revoke(u);
    };
    window.__blobs = { created, revoked };
  });
  let inFlight = 0;
  let peak = 0;
  const fetched = [];
  await lazy.page.route('**/attachments/*/content', async (route) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    fetched.push(route.request().url().split('/attachments/')[1].split('/')[0]);
    await new Promise((r) => setTimeout(r, 500));
    await route.continue();
    inFlight--;
  });
  await lazy.page.goto(new URL(`/families/${familyId}`, process.env.AMS_WEB_URL ?? 'http://localhost:4200').toString());
  await lazy.page.getByRole('tab', { name: 'المرفقات' }).click();
  const grid = lazy.page.getByTestId('att-images');
  await grid.waitFor();
  // The grid starts below the fold: nothing may be fetched until it is scrolled to.
  await lazy.page.waitForTimeout(2000);
  const beforeScroll = fetched.length;
  await grid.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await lazy.page.waitForTimeout(3000);
  const onScreen = await lazy.page.evaluate(() =>
    [...document.querySelectorAll('.att__thumb')]
      .filter((el) => {
        const r = el.querySelector('button').getBoundingClientRect();
        return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
      })
      .map((el) => el.getAttribute('data-att-id')),
  );
  const total = await lazy.page.locator('.att__thumb').count();
  const firstWave = [...fetched];
  proof.check(
    `13 images on a 480 px viewport: 0 fetched below the fold; after scrolling to the grid only the on-screen ones (${onScreen.length} of ${total}), ≤ 4 in flight`,
    total === 13 && beforeScroll === 0 && firstWave.length > 0 && firstWave.length < total && firstWave.every((id) => onScreen.includes(id)) && peak <= 4 && peak >= 2,
    `before scroll ${beforeScroll}, fetched ${firstWave.length} [${firstWave.length === onScreen.length ? 'all on screen' : 'subset'}], on screen ${onScreen.length}, peak in flight ${peak}`,
  );
  for (let i = 0; i < 12; i++) {
    await lazy.page.mouse.wheel(0, 200);
    await lazy.page.waitForTimeout(400);
  }
  await lazy.page.waitForFunction((n) => document.querySelectorAll('.att__thumb img').length === n, total, { timeout: 30000 }).catch(() => {});
  const loaded = await lazy.page.locator('.att__thumb img').count();
  proof.check('scrolling down loads the rest (still ≤ 4 in flight, each fetched once)', loaded === total && peak <= 4 && new Set(fetched).size === fetched.length && fetched.length === total, `loaded ${loaded}/${total}, fetches ${fetched.length}, peak ${peak}`);
  await proof.step(lazy, 'thumbnails lazy-loaded');
  // RD2: the sidebar entry is «المستفيدون» (`bens`, /beneficiaries); an in-app navigation, as the old «الأسر» link.
  await lazy.page.locator('a[data-nav-id="bens"]').first().dispatchEvent('click');
  await lazy.page.waitForURL((u) => u.pathname === '/beneficiaries');
  await lazy.page.waitForTimeout(300);
  const blobs = await lazy.page.evaluate(() => ({ created: window.__blobs.created.length, revoked: window.__blobs.revoked.length, open: window.__blobs.created.filter((u) => !window.__blobs.revoked.includes(u)).length }));
  proof.check('leaving the page revokes every object URL it created (W-R3)', blobs.created >= total && blobs.revoked === blobs.created && blobs.open === 0, JSON.stringify(blobs));
  await lazy.context.close();

  // --- 4b. BS-W7 (C-2): a thumbnail whose request fails → «تعذّر التحميل», not retried; the lightbox retries ----------------
  // The failure is the API's own 404 ProblemDetails (a content read of an id that doesn't exist), replayed by page.route for
  // one real image: the tile's request and the lightbox's first try fail; the next try reaches the API and loads.
  const missing = await fetch(`${API_URL}/api/families/${familyId}/attachments/00000000-0000-0000-0000-000000000001/content`, { headers: { Authorization: `Bearer ${token}` } });
  const missingBody = await missing.text();
  const missingType = missing.headers.get('content-type') ?? 'application/problem+json';
  const missingDetail = JSON.parse(missingBody).detail;
  const fail = await login(browser, 'InventoryManager');
  const target = psql(`select "Id" from ben."Attachments" where "FamilyId" = '${familyId}' and "ContentType" like 'image/%' order by "UploadedAtUtc" limit 1`);
  let targetHits = 0;
  await fail.page.route(`**/attachments/${target}/content`, async (route) => {
    targetHits++;
    if (targetHits <= 2) await route.fulfill({ status: missing.status, contentType: missingType, body: missingBody });
    else await route.continue();
  });
  await visit(fail.page, `/families/${familyId}`);
  await fail.page.getByRole('tab', { name: 'المرفقات' }).click();
  const tile = fail.page.locator(`.att__thumb[data-att-id="${target}"]`);
  await tile.scrollIntoViewIfNeeded();
  await tile.getByTestId('att-thumb-failed').waitFor({ timeout: 15000 });
  const tileText = plainText(await tile.innerText()).trim();
  await fail.page.waitForTimeout(2500);
  const hitsAfterFail = targetHits;
  proof.check('C-2: the failed thumbnail reads «تعذّر التحميل», stays a button, and is not asked again', tileText.includes('تعذّر التحميل') && (await tile.locator('button').count()) === 1 && hitsAfterFail === 1,
    `«${tileText}», requests ${hitsAfterFail} (API ${missing.status} «${missingDetail}»)`);
  await tile.click();
  const lb = fail.page.getByTestId('att-lightbox');
  const lbError = lb.getByRole('alert');
  await lbError.waitFor({ timeout: 10000 });
  const lbText = plainText(await lbError.innerText()).trim();
  proof.check('C-2: the lightbox retries and shows the API\'s own error text', targetHits === 2 && lbText === missingDetail, `requests ${targetHits}; «${lbText}» vs API «${missingDetail}»`);
  await proof.step(fail, 'C-2 failed thumbnail → lightbox error');
  await fail.page.keyboard.press('Escape');
  await tile.click();
  await lb.locator('img').waitFor({ timeout: 10000 });
  await tile.locator('img').waitFor({ timeout: 10000 });
  proof.check('C-2: a later lightbox try loads it, and the tile shows the image', targetHits === 3 && (await tile.getByTestId('att-thumb-failed').count()) === 0, `requests ${targetHits}`);
  await fail.page.keyboard.press('Escape');
  await fail.context.close();

  // --- 5. the Storekeeper: View only -------------------------------------------------------------------------------------
  const sk = await login(browser, 'Storekeeper');
  await visit(sk.page, `/families/${familyId}`);
  await sk.page.getByRole('tab', { name: 'المرفقات' }).click();
  await sk.page.getByTestId('att-images').waitFor();
  const skUpload = await sk.page.getByTestId('att-upload').count();
  const skRemove = await sk.page.getByTestId('beneficiary-attachments').getByRole('button', { name: /^حذف/ }).count();
  proof.check('Storekeeper (Attachments.View only): the list, no upload, no remove', skUpload === 0 && skRemove === 0 && (await sk.page.locator('.att__thumb').count()) === 13, `upload ${skUpload}, remove buttons ${skRemove}`);
  await sk.page.waitForLoadState('networkidle');
  await proof.step(sk, 'attachments, view only');
  await sk.context.close();
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  log(`tag ${tag}, beneficiary ${familyId}`);
  proof.finish();
}
