// association_docs#253: the browser check of the hard design rules (association_docs#232), on every pull request. It opens the built app
// with made-up answers (no server, no real data): `/design-system`, every page and tab of the menu table, and the records, forms
// and sign-in pages of `rules/pages.mjs`, with nothing, a normal day and too much, while loading and after a failure, at six sizes.
//   npm run build && node e2e/cloud/rules.mjs [--only <parts of page ids, with commas>] [--pictures] [--self-test]
// Needs Playwright: npm ci --prefix e2e/cloud, and its Chromium, or AMS_CHROMIUM_PATH.
//
// It fails for: a rule broken on any page; an exception with no reason, or one no longer needed (`rules/lists.mjs`); a made-up
// answer that broke a page; the self-test, which breaks each rule once on purpose.
// The whole result is in e2e/cloud/out/rules/report.json, with a picture of each failure beside it.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './rules/browser.mjs';
import { EXCEPTIONS, exceptionFaults, judge, readList } from './rules/lists.mjs';
import { RULE_NAMES } from './rules/measure.mjs';
import { DESIGN_SYSTEM, menuPages, OTHER_PAGES } from './rules/pages.mjs';
import { run } from './rules/run.mjs';
import * as frame from './rules/scrolling.mjs';
import { selfTest } from './rules/self-test.mjs';
import { readShapes } from './rules/shapes.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/[\\/]$/, '');
const out = join(root, 'e2e/cloud/out');
const arg = (name) => (process.argv.includes(name) ? (process.argv[process.argv.indexOf(name) + 1] ?? '') : null);
const [only, pictures, testOnly] = [arg('--only'), process.argv.includes('--pictures'), process.argv.includes('--self-test')];
const began = Date.now();
const problems = [];
const say = (text = '') => console.log(text);

const shapes = readShapes(root, join(out, 'rules-shapes.json'));
const browser = await launch();
try {
  if (only === null) {
    const { faults, tried } = await selfTest(browser, { root, shapes });
    say(faults.length ? 'The self-test:' : `The self-test: ${tried} things broken on purpose, and each was found.`);
    faults.forEach((f) => say(`  - ${f}`));
    problems.push(...faults);
  }
  if (!testOnly) await check();
} finally {
  await browser.close();
}
say(`\n${problems.length ? `${problems.length} failures` : testOnly ? 'The check finds what it must' : 'The design rules hold on every page'} (${Math.round((Date.now() - began) / 1000)}s)`);
if (problems.length) process.exitCode = 1;

async function check() {
  const all = [...DESIGN_SYSTEM, ...menuPages(), ...OTHER_PAGES];
  const pages = all.filter((p) => only === null || only.split(',').some((part) => p.id.includes(part)));
  const exceptions = readList(root, EXCEPTIONS);
  const lists = exceptionFaults(exceptions, RULE_NAMES);

  // A picture only of what fails, not of an exception.
  const picture = (f) => pictures || judge([f], exceptions, new Set()).failing.length > 0;
  const result = await run({ browser, root, shapes, pages, out: join(out, 'rules'), picture });
  const { failing, excused, unused } = judge(result.faults, exceptions, result.opened);

  if (only === null) for (const e of unused) lists.push(`${EXCEPTIONS}: ${e.page} ${e.rule} «${e.part}» is no longer broken. Take the exception off`);
  writeFileSync(join(out, 'rules', 'report.json'), JSON.stringify({ failing, excused, unused, ...result, faults: undefined, opened: [...result.opened] }, null, 1));

  if (!frame.READY) say('\nNot measured yet: page scrolling and one scrolling area inside another (rules/scrolling.mjs).');
  say(`\nOpened ${pages.length} pages, with ${result.windows.length} windows and tabs opened on them; ${exceptions.length} exceptions.`);
  if (result.unknown.length) say(`No shape for these reads, so they answered nothing (rules/shapes.mjs): ${result.unknown.join(', ')}`);

  const tell = (title, lines) => {
    if (!lines.length) return;
    say(`\n${title}:`);
    lines.slice(0, 60).forEach((l) => say(`  - ${l}`));
    if (lines.length > 60) say(`  and ${lines.length - 60} more in e2e/cloud/out/rules/report.json`);
    problems.push(...lines);
  };
  tell('The exceptions', lists);
  tell('The made-up answers broke a page (a fault of this check, rules/answers.mjs)', result.broken);
  tell('Broken rules', failing.map((f) => `${f.page} at ${f.window}: ${f.rule}: ${f.part} «${f.text}»: ${f.says} (${f.states.join(', ')})${f.picture ? `\n      ${f.picture.slice(root.length + 1)}` : ''}`));
}
