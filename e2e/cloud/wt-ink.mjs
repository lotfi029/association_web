// Linux cloud container only. WT: measures where the INK of each button's label sits inside the button (pixels, at 4x),
// on a few busy pages at 1280 px and 390 px. A label is centred when its ink's middle is within 1 px of the button's
// middle, both ways. Read-only.  node e2e/cloud/wt-ink.mjs
import { launch, log, login, visit } from './login.mjs';

const PAGES = ['/kitchen/production?tab=requests', '/kitchen/production?tab=lines', '/inventory/documents', '/finance/transactions', '/beneficiaries', '/employees'];

/** In the page: decode the PNG with a canvas and find the label's ink box (pixels unlike the button's own fill). */
async function inkInPage(page, buf) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const { width: w, height: h } = c;
    const data = x.getImageData(0, 0, w, h).data;
    const px = (cx, cy) => { const i = (cy * w + cx) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    const m = 4 * 3; // inside the border
    const mx = 4 * 11; // clear of the rounded corners
    const bg = px(mx, Math.floor(h / 2));
    const diff = (q) => Math.abs(q[0] - bg[0]) + Math.abs(q[1] - bg[1]) + Math.abs(q[2] - bg[2]) > 120;
    let top = -1, bottom = -1, left = -1, right = -1;
    for (let yy = m; yy < h - m; yy++) for (let xx = mx; xx < w - mx; xx++) if (diff(px(xx, yy))) {
      if (top < 0) top = yy; bottom = yy;
      if (left < 0 || xx < left) left = xx; if (xx > right) right = xx;
    }
    if (top < 0) return null;
    return { dy: ((top + bottom) / 2 - (h - 1) / 2) / 4, dx: ((left + right) / 2 - (w - 1) / 2) / 4 };
  }, buf.toString('base64'));
}

const browser = await launch();
const rows = [];
try {
  for (const [w, hgt] of [[1280, 800], [390, 844]]) {
    const s = await login(browser, 'Admin', { viewport: { width: w, height: hgt } });
    const state = await s.context.storageState();
    await s.context.close();
    const ctx = await browser.newContext({ viewport: { width: w, height: hgt }, deviceScaleFactor: 4, locale: 'ar-EG', storageState: state });
    const page = await ctx.newPage();
    for (const path of PAGES) {
      await visit(page, path).catch(() => {});
      if (page.url().includes('/login')) { log('not signed in'); break; }
      const btns = page.locator('button.ams-btn:visible');
      const n = Math.min(await btns.count(), 8);
      for (let i = 0; i < n; i++) {
        const b = btns.nth(i);
        const text = ((await b.innerText().catch(() => '')) || '').trim();
        if (!text) continue;
        const buf = await b.screenshot().catch(() => null);
        const r = buf && (await inkInPage(page, buf));
        if (r) rows.push({ w, path, text: text.slice(0, 20), ...r });
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
const off = rows.filter((r) => Math.abs(r.dy) > 1 || Math.abs(r.dx) > 1);
const avg = (k) => (rows.reduce((a, r) => a + r[k], 0) / (rows.length || 1)).toFixed(2);
log(`${rows.length} buttons; mean ink offset dy ${avg('dy')} px (negative = too high), dx ${avg('dx')} px; ${off.length} more than 1 px off`);
for (const r of off) log(`  - @${r.w} ${r.path} «${r.text}» dy ${r.dy} dx ${r.dx}`);
if (off.length) process.exitCode = 1;
