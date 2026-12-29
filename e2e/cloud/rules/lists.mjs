// The exceptions of the check, and what keeps them honest. No page waits for the rules: every page is checked from its first day.
//   exceptions.json  what a page may still break: `{ page, rule, part, sizes?, reason }`, `part` as a failure names it.
//                    One with no reason fails, and so does one that is no longer needed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EXCEPTIONS = 'e2e/cloud/rules/exceptions.json';

export const readList = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

/** An exception holds for its page and for the windows opened on it (`design-system`, `design-system.wizard`). */
const holds = (e, f) => (f.page === e.page || f.page.startsWith(`${e.page}.`)) && f.rule === e.rule && f.part === e.part && (!e.sizes || e.sizes.includes(f.size));

/** What is wrong with the exceptions themselves. */
export function exceptionFaults(exceptions, ruleNames) {
  return exceptions.flatMap((e, i) => {
    const name = `${EXCEPTIONS}: number ${i + 1} (${e.page} ${e.rule} ${e.part})`;
    return [
      ...(typeof e.reason === 'string' && e.reason.trim().length > 10 ? [] : [`${name} gives no reason`]),
      ...(ruleNames.includes(e.rule) && e.page && e.part ? [] : [`${name} names no page, rule or part`]),
    ];
  });
}

/** Sorts the measured faults: `failing`, or `excused` by an exception; and `unused`, the exceptions of the opened pages that
 * excused nothing. */
export function judge(faults, exceptions, opened) {
  const used = new Set();
  const out = { failing: [], excused: [] };
  for (const f of faults) {
    const by = exceptions.filter((e) => holds(e, f));
    by.forEach((e) => used.add(e));
    (by.length ? out.excused : out.failing).push(f);
  }
  return { ...out, unused: exceptions.filter((e) => !used.has(e) && opened.has(e.page)) };
}
