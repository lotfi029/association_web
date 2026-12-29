// association_docs#253: the browser check of the hard design rules (association_docs#232), on every pull request. It opens the built app
// with made-up answers (no server, no real data): `/design-system`, every page and tab of the menu table, and the records, forms
// and sign-in pages of `rules/pages.mjs`, with nothing, a normal day and too much, while loading and after a failure, at six sizes.
//   npm run build && node e2e/cloud/rules.mjs [--only <parts of page ids, with commas>] [--pictures] [--self-test]
// Needs Playwright: npm ci --prefix e2e/cloud, and its Chromium, or AMS_CHROMIUM_PATH.
//
// It fails for: a rule broken on `/design-system` or on a page that has moved; a list that is not honest (`rules/lists.mjs`); a made-up
// answer that broke a page; the self-test, which breaks each rule once on purpose. A page that has not moved is measured and counted.
// The whole result is in e2e/cloud/out/rules/report.json, with a picture of each failure beside it.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './rules/browser.mjs';
import { baseline, EXCEPTIONS, exceptionFaults, judge, listFaults, NOT_MOVED, readList } from './rules/lists.mjs';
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
say(`\n${problems.length ? `${problems.length} failures` : testOnly ? 'The check finds what it must' : 'The design rules hold on every page that has moved'} (${Math.round((Date.now() - began) / 1000)}s)`);
if (problems.length) process.exitCode = 1;

async function check() {
  const all = [...DESIGN_SYSTEM, ...menuPages(), ...OTHER_PAGES];
  const pages = all.filter((p) => only === null || only.split(',').some((part) => p.id.includes(part)));
  const [notMoved, exceptions] = [readList(root, NOT_MOVED), readList(root, EXCEPTIONS)];
  const base = baseline(root);
  const lists = [...listFaults(notMoved, new Set([...menuPages(), ...OTHER_PAGES].map((p) => p.id)), base), ...exceptionFaults(exceptions, RULE_NAMES)];

  const moved = (id) => !notMoved.includes(id);
  // A picture only of what fails: not of a page that has not moved, and not of an exception.
  const picture = (f) => pictures || judge([f], notMoved, exceptions, new Set()).failing.length > 0;
  const result = await run({ browser, root, shapes, pages, out: join(out, 'rules'), picture, moved });
  const { failing, excused, counted, unused } = judge(result.faults, notMoved, exceptions, result.opened);

  if (only === null) for (const e of unused) lists.push(`${EXCEPTIONS}: ${e.page} ${e.rule} «${e.part}» is no longer broken. Take the exception off`);
  writeFileSync(join(out, 'rules', 'report.json'), JSON.stringify({ failing, excused, counted, unused, ...result, faults: undefined, opened: [...result.opened] }, null, 1));

  const still = pages.filter((p) => !moved(p.id));
  if (still.length) {
    const rules = RULE_NAMES.filter((r) => r !== 'scrolling' || frame.READY);
    say(`\nNot moved yet, so only counted (parts that break a rule, at any of the six sizes):\n${'page'.padEnd(34)}${rules.map((r) => r.padStart(10)).join('')}`);
    for (const p of still) say(p.id.padEnd(34) + rules.map((r) => String(new Set(counted.filter((f) => f.page === p.id && f.rule === r).map((f) => f.part)).size || '·').padStart(10)).join(''));
  }
  if (!frame.READY) say('\nNot measured yet: page scrolling and one scrolling area inside another (rules/scrolling.mjs).');
  say(`\nOpened ${pages.length} pages, ${pages.length - still.length} of them checked in full, with ${result.windows.length} windows and tabs opened on them; ${still.length} not moved, ${exceptions.length} exceptions.`);
  if (base.list === null) say(`The not-moved list starts with this change: ${base.from.slice(0, 9)} has none.`);
  if (result.unknown.length) say(`No shape for these reads, so they answered nothing (rules/shapes.mjs): ${result.unknown.join(', ')}`);

  const tell = (title, lines) => {
    if (!lines.length) return;
    say(`\n${title}:`);
    lines.slice(0, 60).forEach((l) => say(`  - ${l}`));
    if (lines.length > 60) say(`  and ${lines.length - 60} more in e2e/cloud/out/rules/report.json`);
    problems.push(...lines);
  };
  tell('The lists', lists);
  tell('The made-up answers broke a page (a fault of this check, rules/answers.mjs)', result.broken);
  tell('Broken rules', failing.map((f) => `${f.page} at ${f.window}: ${f.rule}: ${f.part} «${f.text}»: ${f.says} (${f.states.join(', ')})${f.picture ? `\n      ${f.picture.slice(root.length + 1)}` : ''}`));
}
