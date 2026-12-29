// Linux cloud container only. PHONE (phone layout): every nav page and every hub tab as Admin at phone widths -
//   1. no page is wider than the screen;
//   2. no visible element sticks out past the screen edge (outside a scroll strip);
//   3. no label is cut with an ellipsis (bottom bar, tabs, chips, buttons), but the name of a list's row, which is one line;
//   4. no visible tap target (button, link, tab, select, input) is under 44 px tall (--min), on a touch screen: some
//      targets (the pin buttons) take their full size only there.
// Read-only.  node e2e/cloud/phone.mjs [--widths 390,360] [--only <path-prefix>] [--shots <dir>] [--json <file>] [--min 44]
import { mkdirSync, writeFileSync } from 'node:fs';
import { pageForPath } from '../../src/app/core/nav/ia.ts';
import { collectNav, hubTabs, launch, log, login, visit } from './login.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
};
const WIDTHS = (arg('--widths') ?? '390,360').split(',').map(Number);
const ONLY = arg('--only');
const SHOTS = arg('--shots');
const JSON_OUT = arg('--json');
const MIN_TAP = Number(arg('--min') ?? 44);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

function audit(MIN_TAP) {
  const vw = document.documentElement.clientWidth;
  const out = { overflow: document.documentElement.scrollWidth - vw, sticking: [], cut: [], small: [] };
  const name = (el) => {
    const cls = (el.className && el.className.baseVal === undefined ? el.className : '').toString().trim().split(/\s+/)[0];
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}`;
  };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[hidden], [aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // A scroll strip (overflow-x auto/scroll/hidden) clips its children on purpose; report it, not its children.
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') return true;
    }
    return false;
  };
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.sb, .app-sidebar, [role="menu"], [role="listbox"], .cdk-visually-hidden, .sr-only, svg')) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if ((r.right > vw + 1 || r.left < -1) && !clipped(el) && getComputedStyle(el).position !== 'fixed') {
      const key = name(el);
      if (!seen.has(key)) {
        seen.add(key);
        out.sticking.push(`${key} [${Math.round(r.left)}..${Math.round(r.right)}]`);
      }
    }
    const cs = getComputedStyle(el);
    // The name of a row is one line, cut with «…», in a card too (spec 232); its record says it whole. Every other label and value stays whole.
    const rowName = el.closest('.ams-stack-main, .ams-row__name, .ams-row__sub, .ams-row__now, td:not([data-label]), th:not([data-label])');
    if (!rowName && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && el.innerText.trim()) {
      out.cut.push(`${name(el)} «${el.innerText.trim().slice(0, 40)}»`);
    }
  }
  for (const el of document.querySelectorAll('button, a.ams-btn, [role="tab"], select, input:not([type=checkbox]):not([type=radio]), .chip')) {
    if (el.closest('.sb, [role="menu"], table, .cdk-visually-hidden, .sr-only') || !visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.height < MIN_TAP && r.width > 0) out.small.push(`${name(el)} «${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 24)}» ${Math.round(r.height)}px`);
  }
  out.small = [...new Set(out.small)].slice(0, 12);
  out.cut = [...new Set(out.cut)].slice(0, 12);
  return out;
}

const browser = await launch();
const report = [];
let findings = 0;
try {
  const s = await login(browser, 'Admin');
  const nav = await collectNav(s.page);
  let paths = [...new Set(Object.values(nav.hrefs))].filter((p) => p && p.startsWith('/'));
  if (ONLY) paths = paths.filter((p) => p.startsWith(ONLY));
  await s.context.close();
  for (const w of WIDTHS) {
    const v = await login(browser, 'Admin', { viewport: { width: w, height: 844 }, touch: true });
    for (const path of paths) {
      await visit(v.page, path);
      const tabs = await hubTabs(v.page);
      const withTab = (t) => {
        const u = new URL(path, 'http://x');
        const page = pageForPath(u.pathname);
        // The page's own way to name a tab: a path segment, or its query param.
        if (page.tabFromPath) return `${page.path}/${t}`;
        u.searchParams.set(page.tabParam, t);
        return `${u.pathname}${u.search}`;
      };
      const targets = tabs.length > 1 ? tabs.map(withTab) : [path];
      for (const target of targets) {
        if (target !== path) await visit(v.page, target);
        const a = await v.page.evaluate(audit, MIN_TAP);
        const n = (a.overflow > 1 ? 1 : 0) + a.sticking.length + a.cut.length + a.small.length;
        findings += n;
        report.push({ width: w, page: target, ...a });
        if (n) log(`@${w} ${target}: overflow ${a.overflow}px, sticking ${a.sticking.length}, cut ${a.cut.length}, small ${a.small.length}`);
        if (SHOTS) await v.page.screenshot({ path: `${SHOTS}/${w}${target.replace(/[/?=&]/g, '_')}.png`, fullPage: true });
      }
    }
    await v.context.close();
  }
} finally {
  await browser.close();
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 1));
log(`phone: ${report.length} screens, ${findings} findings`);
if (findings) process.exitCode = 1;
