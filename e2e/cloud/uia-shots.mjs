// Linux cloud container only. UIA-W before/after screenshots (docs/uia-w/). Run once per build:
//   AMS_WEB_URL=http://localhost:4300 node e2e/cloud/uia-shots.mjs before P     (master, served from a worktree)
//   node e2e/cloud/uia-shots.mjs after P
// Real /login per role; compressed JPEGs, no secrets in them (KPROOF data only).
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, log, login, visit } from './login.mjs';

const [when = 'after', phase = 'P'] = process.argv.slice(2);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'uia-w');
mkdirSync(OUT, { recursive: true });

/** phase → [{ name, role, path, widths, prepare?(page) }] */
const SHOTS = {
  P: [
    { name: 'documents', role: 'Storekeeper', path: '/inventory/documents?page=3&pageSize=20', widths: [1440, 1100, 390], pager: true },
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
    }
    await s.context.close();
  }
} finally {
  await browser.close();
}
