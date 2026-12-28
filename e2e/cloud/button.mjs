// Linux cloud container only. association_docs#251: the shared button, measured in a browser on the built app. It needs no
// server and no data: the file server below answers the app's own files, and `/design-system` opens signed in with empty lists.
// It copies the page's real buttons, writes each action word in them, and reads the pixels.
//   npm run build && node e2e/cloud/button.mjs [folder of the build]
// It fails when the letters of a word are more than 1.5px from the middle (1px sideways), when a button has a height that is
// not 38, 32 or (up to 900px wide) 44, when a state changes its size, or when an icon is not 18px and centred.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log } from './login.mjs';

const ROOT = resolve(process.argv[2] ?? fileURLToPath(new URL('../../dist/association_web/browser', import.meta.url)));
const WORDS = [
  'حفظ', 'إلغاء', 'إغلاق', 'تعديل', 'إضافة', 'حذف', 'استلام', 'صرف', 'تحويل', 'تسوية', 'شراء', 'إرجاع', 'تمديد', 'تصدير', 'طباعة',
  'تنفيذ', 'تأكيد الأمر', 'مستند جديد', 'إعادة المحاولة', 'عرض الكل',
];
const KINDS = ['primary', 'secondary', 'ghost', 'danger'];
const SCREENS = [
  { name: 'desktop', width: 1440, height: 900, scale: 1, heights: { md: 38, sm: 32 } },
  { name: 'desktop, sharp', width: 1440, height: 900, scale: 2, heights: { md: 38, sm: 32 } },
  { name: 'tablet', width: 768, height: 1024, scale: 2, heights: { md: 44, sm: 44 } },
  { name: 'phone', width: 390, height: 844, scale: 3, heights: { md: 44, sm: 44 } },
];
const UP = 1.5;
const SIDE = 1;
const ROOM = 0.01; // for the arithmetic, not for the eye

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const id = '00000000-0000-4000-8000-000000000001';
const exp = Math.floor(Date.now() / 1000) + 3600;
const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const until = new Date(exp * 1000).toISOString();
const session = JSON.stringify({
  accessToken: `${part({ alg: 'none' })}.${part({ sub: id, nameid: id, employeeId: id, unique_name: 'x', name: 'x', permission: [], role: ['Admin'], exp })}.x`,
  accessTokenExpiresAt: until, sessionExpiresAt: until, mustChangePassword: false, employeeId: id,
});
const server = createServer((req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  if (path.startsWith('/api/')) {
    res.setHeader('content-type', 'application/json');
    return res.end(path === '/api/auth/refresh' ? session : '[]');
  }
  let file = join(ROOT, path);
  if (!file.startsWith(ROOT) || !existsSync(file) || statSync(file).isDirectory()) file = join(ROOT, 'index.html');
  res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream');
  return createReadStream(file).pipe(res);
});

/** In the page: a grid of copies of the real buttons, one per kind, size and word, on a white sheet over everything. */
function grid({ words, kinds }) {
  document.getElementById('proof')?.remove();
  const sheet = Object.assign(document.createElement('div'), { id: 'proof' });
  sheet.style.cssText = 'position:absolute;inset:0 0 auto 0;z-index:99999;background:#fff;padding:8px;display:flex;flex-wrap:wrap;gap:8px';
  const seed = [...document.querySelectorAll('.ams-btn')].find((b) => !b.closest('[data-density]') && !b.disabled);
  const boxes = [];
  for (const kind of kinds) for (const size of ['md', 'sm']) for (const word of words) {
    const b = seed.cloneNode(false);
    b.className = `ams-btn ams-btn--${kind} ams-btn--${size}`;
    b.textContent = word;
    b.style.transition = 'none';
    sheet.append(b);
    boxes.push({ b, kind, size, word });
  }
  document.body.append(sheet);
  scrollTo(0, 0);
  return boxes.map(({ b, kind, size, word }) => {
    const r = b.getBoundingClientRect();
    return { kind, size, word, x: r.x, y: r.y, w: r.width, h: r.height };
  });
}

/** In the page: where the ink of each button is, from the picture: its distance from the button's middle, in CSS pixels. */
async function ink({ png, boxes, scale }) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  return boxes.map((b) => {
    const [bx, by, bw, bh] = [b.x, b.y, b.w, b.h].map((v) => Math.round(v * scale));
    const { data } = x.getImageData(bx, by, bw, bh);
    const at = (px, py) => data.subarray((py * bw + px) * 4, (py * bw + px) * 4 + 3);
    const inset = Math.round(6 * scale);
    const paper = at(inset, Math.floor(bh / 2));
    const far = (q) => Math.abs(q[0] - paper[0]) + Math.abs(q[1] - paper[1]) + Math.abs(q[2] - paper[2]);
    let most = 0;
    for (let py = inset / 2; py < bh - inset / 2; py++) for (let px = inset; px < bw - inset; px++) most = Math.max(most, far(at(px, Math.floor(py))));
    let [top, bottom, left, right] = [bh, -1, bw, -1];
    for (let py = Math.ceil(inset / 2); py < bh - inset / 2; py++) for (let px = inset; px < bw - inset; px++) if (far(at(px, py)) > most * 0.35) {
      top = Math.min(top, py); bottom = Math.max(bottom, py); left = Math.min(left, px); right = Math.max(right, px);
    }
    // From the button's exact box, not the rounded one the picture was cut by. + = below the middle.
    return { ...b, dy: (by + (top + bottom + 1) / 2) / scale - (b.y + b.h / 2), dx: (bx + (left + right + 1) / 2) / scale - (b.x + b.w / 2) };
  });
}

if (!existsSync(join(ROOT, 'index.html'))) throw new Error(`no build in ${ROOT}: run npm run build first`);
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/design-system`;
const browser = await launch();
const faults = [];
try {
  await Promise.all(SCREENS.map(async (s) => {
    const page = await (await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale, locale: 'ar-EG' })).newPage();
    await page.goto(url);
    await page.locator('.ams-btn--primary').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const boxes = await page.evaluate(grid, { words: WORDS, kinds: KINDS });
    await page.evaluate(() => document.fonts.ready);
    const png = (await page.locator('#proof').screenshot()).toString('base64');
    const rows = await page.evaluate(ink, { png, boxes, scale: s.scale });
    const spread = (size) => {
      const l = rows.filter((r) => r.size === size).sort((a, b) => a.dy - b.dy);
      const say = (r) => `${r.dy.toFixed(2)} «${r.word}»`;
      return `${size} ${l[0].h}px: ${say(l[0])} to ${say(l.at(-1))}, sideways up to ${Math.max(...l.map((r) => Math.abs(r.dx))).toFixed(2)}`;
    };
    log(`${s.name} ${s.width}px @${s.scale}: ${spread('md')} | ${spread('sm')}`);
    for (const r of rows) {
      const name = `${s.name}: ${r.kind} ${r.size} «${r.word}»`;
      if (Math.abs(r.dy) > UP + ROOM) faults.push(`${name} is ${r.dy.toFixed(2)}px from the middle`);
      if (Math.abs(r.dx) > SIDE + ROOM) faults.push(`${name} is ${r.dx.toFixed(2)}px to the side`);
      if (r.h !== s.heights[r.size]) faults.push(`${name} is ${r.h}px high`);
    }
    if (process.env.SHOTS) await page.locator('#proof').screenshot({ path: join(process.env.SHOTS, `button-${s.name.replace(/\W+/g, '-')}.png`) });
    await page.evaluate(() => document.getElementById('proof').remove());
    faults.push(...(await page.evaluate(real, s.heights)).map((f) => `${s.name}: ${f}`));
    faults.push(...(await states(page)).map((f) => `${s.name}: ${f}`));
    await page.context().close();
  }));
} finally {
  await browser.close();
  server.close();
}

/** The real button of the page, resting, hovered, focused, off and working: one box in all five. And an off button with a
 * reason can be reached and says it. */
async function states(page) {
  const out = [];
  const panel = page.locator('section.panel', { has: page.locator('h2', { hasText: /^الأزرار$/ }) });
  const b = panel.locator('.ams-btn').first();
  await b.scrollIntoViewIfNeeded();
  const size = () => b.evaluate((e) => { const r = e.getBoundingClientRect(); return `${r.width} by ${r.height}`; });
  const seen = { resting: await size() };
  await b.hover(); seen.hovered = await size();
  await b.focus(); seen.focused = await size();
  await b.evaluate((e) => { e.disabled = true; }); seen.off = await size();
  await b.evaluate((e) => { e.disabled = false; e.classList.add('ams-btn--busy'); }); seen.working = await size();
  await b.evaluate((e) => e.classList.remove('ams-btn--busy'));
  for (const [state, box] of Object.entries(seen)) if (box !== seen.resting) out.push(`the button is ${box} when ${state}, ${seen.resting} at rest`);
  const off = panel.locator('.ams-btn[aria-disabled="true"][title]').first();
  if (!(await off.count())) return [...out, 'no button on the page says why it is off'];
  await off.focus();
  const said = await off.evaluate((e) => document.activeElement === e && !!document.getElementById(e.getAttribute('aria-describedby') ?? '')?.textContent);
  if (!said) out.push('an off button with a reason cannot be reached, or does not say it');
  if (process.env.SHOTS) await panel.screenshot({ path: join(process.env.SHOTS, `demo-${page.viewportSize().width}.png`) });
  return out;
}

/** In the page: the page's own shared buttons, as they stand: heights, icons, and an icon-only button square with a name. */
function real(heights) {
  const out = [];
  for (const b of document.querySelectorAll('.ams-btn')) {
    const r = b.getBoundingClientRect();
    if (!r.width) continue;
    const name = `«${(b.innerText || b.getAttribute('aria-label') || '?').trim()}»`;
    const want = heights[b.classList.contains('ams-btn--sm') ? 'sm' : 'md'];
    if (Math.abs(r.height - want) > 0.01) out.push(`${name} is ${r.height}px high, not ${want}`);
    if (b.classList.contains('ams-btn--icon')) {
      if (Math.abs(r.width - r.height) > 0.01) out.push(`${name} is not square: ${r.width} by ${r.height}`);
      if (!b.getAttribute('aria-label')) out.push(`${name} has no name for screen readers`);
    }
    const i = b.querySelector('ams-icon svg')?.getBoundingClientRect();
    if (i && i.width !== 18) out.push(`${name}: its icon is ${i.width}px, not 18`);
    if (i && Math.abs((i.top + i.bottom) / 2 - (r.top + r.bottom) / 2) > 0.5) out.push(`${name}: its icon is not in the middle`);
  }
  return out;
}

for (const f of faults.slice(0, 40)) log(`  - ${f}`);
log(faults.length ? `${faults.length} faults` : 'the shared button follows the rules');
if (faults.length) process.exitCode = 1;
