// Linux cloud container only. UIA-W before/after screenshots (docs/uia-w/). Run once per build:
//   AMS_WEB_URL=http://localhost:4300 node e2e/cloud/uia-shots.mjs before P     (master, served from a worktree)
//   node e2e/cloud/uia-shots.mjs after P
// Real /login per role; compressed JPEGs, no secrets in them (KPROOF data only).
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, visit } from './login.mjs';

const [when = 'after', phase = 'P'] = process.argv.slice(2);
// INV3-W: AMS_SHOTS_DIR writes a re-run elsewhere (docs/uia-w holds the historical UIA-W record).
const OUT = process.env.AMS_SHOTS_DIR ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'uia-w');
mkdirSync(OUT, { recursive: true });

/** phase → [{ name, role, path, widths, prepare?(page) }] */
const SHOTS = {
  P: [
    // INV2-S8: «المستندات» is the stock entries list now (1-based paging, the same pager).
    // INV3-W: V3's «المستندات» is /inventory/documents again (same pager; the drafts are in uia-seed's KPROOF-UIA store,
    // which the Storekeeper's header warehouse narrows to - `prepare` picks it).
    {
      name: 'documents', role: 'Storekeeper', path: '/inventory/documents?page=3&pageSize=20', widths: [1440, 1100, 390], pager: true,
      prepare: async (page, width) => {
        if (width !== 1440) return;
        const select = page.locator('#app-shell-warehouse-scope');
        const value = await select.locator('option', { hasText: 'KPROOF-UIA مخزن' }).first().getAttribute('value').catch(() => null);
        if (value) await select.selectOption(value);
        await page.waitForLoadState('networkidle');
        await visit(page, '/inventory/documents?page=3&pageSize=20'); // a warehouse change goes back to page 1
      },
    },
  ],
  // UIA-S: the sidebar. Before (master) has no collapse button and no flyout: the same frames show what it had.
  S: [
    { name: 'expanded', role: 'Admin', path: '/kitchen/production', widths: [1440] },
    {
      name: 'collapsed',
      role: 'Admin',
      path: '/kitchen/production',
      widths: [1440],
      prepare: async (page) => {
        if (await page.locator('[data-testid="sb-collapse"]').isVisible()) await page.click('[data-testid="sb-collapse"]');
      },
      cleanup: async (page) => {
        if (await page.locator('app-shell.shell--rail').count()) await page.click('[data-testid="sb-collapse"]');
      },
    },
    {
      name: 'rail-flyout',
      role: 'Admin',
      path: '/kitchen/production',
      widths: [1100],
      prepare: async (page) => {
        await page.focus('[data-mod-id="kit"]');
      },
    },
    {
      name: 'drawer',
      role: 'Admin',
      path: '/kitchen/production',
      widths: [390],
      prepare: async (page) => {
        await page.click('.tb__menu button');
        await page.locator('[data-group-id="kit"]').scrollIntoViewIfNeeded();
      },
    },
  ],
  // UIA-R: the Reports page — the catalog (master: the side list), an inventory report and a finance statement.
  R: [
    { name: 'catalog', role: 'Admin', path: '/reports', widths: [1440, 390] },
    // INV3-W: the INV2 «current-stock» report is V3's «stock-balance».
    { name: 'inventory-report', role: 'Admin', path: '/reports?m=inventory&r=stock-balance', widths: [1440] },
    { name: 'finance-report', role: 'Admin', path: '/reports?m=finance&r=fund', widths: [1440, 390] },
  ],
};

const browser = await launch();
try {
  for (const shot of SHOTS[phase] ?? []) {
    const s = await login(browser, shot.role);
    await visit(s.page, shot.path);
    for (const width of shot.widths) {
      await s.page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await s.page.waitForTimeout(500);
      if (shot.prepare) await shot.prepare(s.page, width);
      const file = join(OUT, `${phase}-${shot.name}-${width}-${when}.jpg`);
      // The pager sits under a long table: shoot the page's foot so the pager is in frame.
      if (shot.pager) await s.page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await s.page.waitForTimeout(300);
      await s.page.screenshot({ path: file, type: 'jpeg', quality: 60 });
      log(`shot ${file}`);
      if (shot.cleanup) await shot.cleanup(s.page);
    }
    await s.context.close();
  }
} finally {
  await browser.close();
}
