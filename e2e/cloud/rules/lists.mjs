// The two lists of the check, and what keeps them honest.
//   not-moved.json   the pages that have not moved to the rules yet. The check opens them and counts what they break, but they
//                    do not fail it. The list only gets shorter: an id that is not on it at the base of this change fails.
//   exceptions.json  what a checked page may still break: `{ page, rule, part, sizes?, reason }`, `part` as a failure names it.
//                    One with no reason fails, and so does one that is no longer needed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const NOT_MOVED = 'e2e/cloud/rules/not-moved.json';
export const EXCEPTIONS = 'e2e/cloud/rules/exceptions.json';

export const readList = (root, file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

/** The not-moved list at the base of this change: `{ list, from }`, `list` null when the base has no such file yet, or
 * `{ problem }` when the base cannot be read. In CI the base is the first parent (a pull request is checked as its merge into
 * `master`, a push to `master` as its last merge), so the checkout needs two commits (`fetch-depth: 2`). On a computer it is
 * where the branch left `origin/master`. */
export function baseline(root, env = process.env) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let from;
  try {
    from = git('rev-parse', '--verify', `${env.RULES_BASE || (env.GITHUB_ACTIONS === 'true' ? 'HEAD^1' : git('merge-base', 'HEAD', 'origin/master'))}^{commit}`);
  } catch {
    return { problem: 'the base of this change cannot be read, so nobody can say whether the not-moved list grew. In CI the checkout needs fetch-depth: 2; on a computer run git fetch origin master' };
  }
  return { from, list: git('ls-tree', '--name-only', from, '--', NOT_MOVED) ? JSON.parse(git('show', `${from}:${NOT_MOVED}`)) : null };
}

/** Screens that went, as they were, to another page of the menu: the new id, then the one before. The new id takes the old
 * one's place on the not-moved list, so nothing was added; the screen still has to leave the list. */
export const RENAMED = {
  // association_docs#234: the setup beside the items and the suppliers is on the inventory's «الإعدادات».
  'invsetup.groups': 'items.groups',
  'invsetup.attributes': 'items.attributes',
  'invsetup.uoms': 'items.uoms',
  'invsetup.supplier-types': 'sups.types',
};

/** What is wrong with the not-moved list. `known`: the ids of every page that is opened. */
export function listFaults(list, known, base, renamed = RENAMED) {
  const inPlace = (id) => base.list.includes(id) || (base.list.includes(renamed[id]) && !known.has(renamed[id]));
  const out = [];
  const twice = list.filter((id, i) => list.indexOf(id) !== i);
  for (const id of twice) out.push(`${NOT_MOVED}: «${id}» stands twice`);
  for (const id of list) if (!known.has(id)) out.push(`${NOT_MOVED}: «${id}» is not a page of the menu table or of pages.mjs. Take it off the list`);
  if (base.problem) out.push(base.problem);
  else if (base.list) for (const id of list) if (!inPlace(id)) out.push(`${NOT_MOVED}: «${id}» was added. The list only gets shorter: a new page follows the rules from its first day`);
  return out;
}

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

/** Sorts the measured faults: `failing`, `excused` by an exception, `counted` on a page that has not moved; and `unused`, the
 * exceptions of the opened pages that excused nothing. */
export function judge(faults, notMoved, exceptions, opened) {
  const used = new Set();
  const out = { failing: [], excused: [], counted: [] };
  for (const f of faults) {
    if (notMoved.includes(f.page)) { out.counted.push(f); continue; }
    const by = exceptions.filter((e) => holds(e, f));
    by.forEach((e) => used.add(e));
    (by.length ? out.excused : out.failing).push(f);
  }
  return { ...out, unused: exceptions.filter((e) => !used.has(e) && opened.has(e.page)) };
}
