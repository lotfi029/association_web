// D9 live proof (design v2 close-out — docs/DESIGN-V2-PLAN.md §2 D9): the full sweep. For each role (argv, default all
// nine), through the real /login: every nav page the role sees (the rendered sidebar — w12's own walk) and every tab
// of it, then
//   - the step: zero 403 on the calls the screen made, no visible GUID;
//   - Arabic only (`latinWords`, w12's allowances: codes / stored data);
//   - axe: 0 serious / critical (WCAG 2.0/2.1 A + AA);
//   - responsive 390 / 768 / 1440: no horizontal scroll (screenshots e2e/cloud/out/d9-<role>-<page>[-<tab>]-<width>.png).
// Prints the per-role walkthrough table and writes results/d9-<roles>.json. Read-only: no data is created.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectNav, hubTabs, latinWords, launch, log, login, Proof, ROLES, tabSel, visit } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const roles = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(ROLES);
const proof = new Proof(`d9-${roles.join('-')}`);
const browser = await launch();
const ALLOW = ['Bank', 'test', 'login', 'product', 'association', 'stock', 'suite', 'position']; // w12's: stored data words (seeded names, notes)
const walkthrough = [];

async function navLinks(page) {
  const nav = await collectNav(page);
  const links = [];
  for (const [mod, ids] of Object.entries(nav.items)) {
    for (const id of ids) if (nav.hrefs[id] && !links.some((l) => l.href === nav.hrefs[id])) links.push({ mod, id, href: nav.hrefs[id] });
  }
  return links;
}

try {
  for (const role of roles) {
    const s = await login(browser, role);
    const row = { role, pages: 0, tabs: 0, axeSerious: 0, sweepFailures: 0, latin: 0, r403: 0, guids: 0 };
    const links = await navLinks(s.page);
    for (const link of links) {
      await visit(s.page, link.href);
      row.pages++;
      const tabs = await hubTabs(s.page);
      for (const [i, tab] of (tabs.length ? tabs : [null]).entries()) {
        if (i > 0) {
          await s.page.locator(tabSel(tab)).first().click();
          await s.page.waitForLoadState('networkidle');
          await s.page.waitForTimeout(300);
        }
        await s.page.locator('tr.ams-table-row, ams-empty, .ams-table-cards').first().waitFor({ timeout: 4000 }).catch(() => {});
        const label = `${link.mod}/${link.id}${tab ? ` › ${tab}` : ''}`;
        const r = await proof.step(s, `sweep ${label}`);
        row.tabs++;
        row.r403 += r.forbidden.length;
        row.guids += r.guids.length;
        const words = await latinWords(s.page, 'body', { allow: ALLOW });
        row.latin += words.length;
        proof.check(`Arabic-only ${label} (${role})`, words.length === 0, words.join(', ') || 'none');
        const issues = await proof.axe(s, `d9 ${label}`);
        row.axeSerious += issues.length;
        const name = `d9-${role}-${link.id}${tab ? `-${tab}` : ''}`;
        const sweep = await proof.sweep(s, name);
        row.sweepFailures += sweep.filter((x) => !x.ok).length;
      }
    }
    log(`${role}: ${row.pages} pages, ${row.tabs} page×tab, axe ${row.axeSerious}, sweep failures ${row.sweepFailures}, latin ${row.latin}, 403 ${row.r403}, GUIDs ${row.guids}`);
    walkthrough.push(row);
    await s.context.close();
  }
} catch (error) {
  proof.fail(`aborted: ${error?.stack ?? error}`);
} finally {
  await browser.close();
  const dir = join(HERE, 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `d9-walkthrough-${roles.join('-')}.json`), JSON.stringify(walkthrough, null, 2));
  log('| Role | Pages | Page × tab | Axe serious | Sweep failures (×3 widths) | Latin | 403 | GUIDs |');
  for (const r of walkthrough) log(`| ${r.role} | ${r.pages} | ${r.tabs} | ${r.axeSerious} | ${r.sweepFailures} | ${r.latin} | ${r.r403} | ${r.guids} |`);
  proof.finish();
}
