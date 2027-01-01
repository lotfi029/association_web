// `npm run worktree:make` and `npm run worktree:remove` are run as a person runs them, in a small repo of their own in the temp folder with a bare
// repo as its origin. `npm` is a stand-in there: it writes down what it was asked, so no test needs the network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// `native` also writes a short Windows name (RUNNER~1) in full, as git does in the paths it gives.
const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'worktree-')));
after(() => rmSync(root, { recursive: true, force: true }));
const main = join(root, 'web');
const SETS = ['node_modules', 'e2e/cloud/node_modules'];

const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const git = (cwd, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`);
  return stdout.trim();
};
const commit = (cwd, message) => {
  git(cwd, 'add', '.');
  git(cwd, 'commit', '-m', message);
};

put(join(root, 'bin/npm'), '#!/bin/sh\nmkdir node_modules && echo "$@" > node_modules/asked.txt\n');
put(join(root, 'bin/npm.cmd'), '@mkdir node_modules && @echo %*> node_modules\\asked.txt\r\n');
chmodSync(join(root, 'bin/npm'), 0o755);

git(root, 'init', '--bare', '-b', 'master', 'origin.git');
git(root, 'init', '-b', 'master', 'web');
for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) git(main, 'config', key, value);
git(main, 'remote', 'add', 'origin', join(root, 'origin.git'));
// With the slash at the end git does not ignore a link of that name, as in this repo's own .gitignore for e2e/cloud.
put(join(main, '.gitignore'), 'node_modules/\n');
for (const dir of ['', 'e2e/cloud']) {
  put(join(main, dir, 'package.json'), '{}\n');
  put(join(main, dir, 'package-lock.json'), '{ "lockfileVersion": 3 }\n');
  put(join(main, dir, 'node_modules/one/index.js'), '');
  put(join(main, dir, 'node_modules/two/index.js'), '');
}
for (const name of ['worktree-make.mjs', 'worktree-remove.mjs']) {
  const source = fileURLToPath(new URL(name, import.meta.url));
  if (existsSync(source)) cpSync(source, join(main, 'scripts', name));
}
commit(main, 'first');
git(main, 'push', '-u', 'origin', 'master');

/** Runs one of the two commands and gives its exit code and all that it said. */
function run(command, ...args) {
  const env = { ...process.env, PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` };
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(main, `scripts/worktree-${command}.mjs`), ...args], { cwd: main, encoding: 'utf8', env });
  return { status, said: stdout + stderr };
}
const isLink = (path) => lstatSync(path).isSymbolicLink();

test('make: beside this checkout, from the newest origin/master, with both package sets linked', () => {
  // Someone else moves master on, so the checkout's own origin/master is old.
  git(root, 'clone', 'origin.git', 'other');
  for (const [key, value] of [['user.name', 'Other'], ['user.email', 'other@example.com'], ['commit.gpgsign', 'false']]) git(join(root, 'other'), 'config', key, value);
  put(join(root, 'other/new.txt'), 'new\n');
  commit(join(root, 'other'), 'second');
  git(join(root, 'other'), 'push', 'origin', 'master');

  const { status, said } = run('make', 'claude/one');
  assert.equal(status, 0, said);
  const made = join(root, 'web-claude-one');
  assert.ok(existsSync(join(made, 'new.txt')));
  assert.equal(git(made, 'branch', '--show-current'), 'claude/one');
  for (const set of SETS) {
    assert.ok(isLink(join(made, set)), set);
    assert.equal(realpathSync(join(made, set)), join(main, set));
  }
});

for (const [branch, file, own, linked] of [
  ['claude/lock', 'e2e/cloud/package-lock.json', 'e2e/cloud/node_modules', 'node_modules'],
  ['claude/package', 'package.json', 'node_modules', 'e2e/cloud/node_modules'],
]) test(`make: a changed ${file} is said, and that set is installed in the worktree`, () => {
  const other = join(root, 'other');
  const before = readFileSync(join(other, file), 'utf8');
  const shared = SETS.map((set) => readdirSync(join(main, set)));
  put(join(other, file), '{ "changed": true }\n');
  commit(other, `change ${file}`);
  git(other, 'push', 'origin', 'master');

  const { status, said } = run('make', branch);
  assert.equal(status, 0, said);
  const made = join(root, `web-${branch.replace('/', '-')}`);
  assert.ok(said.includes(`${own}: ${file} is not the same as in ${main}, so it is installed here`), said);
  assert.ok(!isLink(join(made, own)));
  assert.match(readFileSync(join(made, own, 'asked.txt'), 'utf8'), /^ci\b/);
  assert.ok(isLink(join(made, linked)));
  assert.deepEqual(SETS.map((set) => readdirSync(join(main, set))), shared);

  put(join(other, file), before);
  commit(other, `put ${file} back`);
  git(other, 'push', 'origin', 'master');
});

test('make: other line endings are not another package set: git on Windows writes CRLF into the new worktree', () => {
  git(main, 'config', 'core.autocrlf', 'true');
  try {
    const { status, said } = run('make', 'claude/crlf');
    assert.equal(status, 0, said);
    const made = join(root, 'web-claude-crlf');
    assert.equal(readFileSync(join(made, 'package.json'), 'utf8'), '{}\r\n');
    for (const set of SETS) assert.ok(isLink(join(made, set)), said);
  } finally {
    git(main, 'config', '--unset', 'core.autocrlf');
  }
});

/** Every file and folder in the two shared package sets. */
const entries = () => SETS.map((set) => readdirSync(join(main, set), { recursive: true }).length);

test('remove: the links are taken away first, then the worktree; the shared sets keep every entry', () => {
  const before = entries();
  assert.deepEqual(before, [4, 4]);
  // git itself refuses here while one of the links is still there: the .gitignore above does not cover a link.
  const { status, said } = run('remove', 'claude/one');
  assert.equal(status, 0, said);
  assert.ok(!existsSync(join(root, 'web-claude-one')));
  assert.ok(!git(main, 'worktree', 'list').includes('web-claude-one'));
  assert.deepEqual(entries(), before);
});

/** `remove` must say no for the reason `why` and leave the worktree of `branch` as it is, with its links. */
function refuses(branch, why) {
  const made = join(root, `web-${branch.replace('/', '-')}`);
  const state = () => [git(made, 'status', '--porcelain', '--untracked-files=all'), git(made, 'rev-parse', 'HEAD'), SETS.map((set) => isLink(join(made, set)))];
  const before = state();
  assert.deepEqual(before[2], [true, true]);
  const { status, said } = run('remove', branch);
  assert.equal(status, 1, said);
  assert.ok(said.includes(why), said);
  assert.ok(SETS.every((set) => existsSync(join(made, set))), 'the links are still there');
  assert.deepEqual(state(), before);
}

test('remove: refuses when there is uncommitted work, a new file or a changed one', () => {
  assert.equal(run('make', 'claude/dirty').status, 0);
  const made = join(root, 'web-claude-dirty');
  put(join(made, 'note.txt'), 'mine\n');
  refuses('claude/dirty', 'uncommitted work.\n?? note.txt');
  rmSync(join(made, 'note.txt'));
  put(join(made, 'new.txt'), 'changed\n');
  refuses('claude/dirty', 'uncommitted work.\n M new.txt');
});

test('remove: refuses when a commit is not pushed or there is no upstream, and removes once it is pushed', () => {
  assert.equal(run('make', 'claude/ahead').status, 0);
  const made = join(root, 'web-claude-ahead');
  put(join(made, 'work.txt'), 'work\n');
  git(made, 'add', 'work.txt');
  git(made, 'commit', '-m', 'work');
  refuses('claude/ahead', '1 commit(s) not pushed to origin/master');
  git(made, 'branch', '--unset-upstream');
  refuses('claude/ahead', 'no upstream');
  git(made, 'push', '-u', 'origin', 'claude/ahead');
  const { status, said } = run('remove', 'claude/ahead');
  assert.equal(status, 0, said);
  assert.ok(!existsSync(made));
});

/** A worktree of `branch` with one commit that was pushed, and whose branch on origin was then deleted and pruned. `merge` puts its work on master. */
function mergedAndPruned(branch, ...merge) {
  assert.equal(run('make', branch).status, 0);
  const made = join(root, `web-${branch.replace('/', '-')}`);
  const other = join(root, 'other');
  put(join(made, `${branch}.txt`), 'work\n');
  git(made, 'add', `${branch}.txt`);
  git(made, 'commit', '-m', 'work');
  git(made, 'push', '-u', 'origin', branch);
  git(other, 'pull', 'origin', 'master');
  git(other, 'fetch', 'origin', branch);
  git(other, 'merge', ...merge, 'FETCH_HEAD');
  if (merge.includes('--squash')) git(other, 'commit', '-m', 'squashed');
  git(other, 'push', 'origin', 'master');
  git(other, 'push', 'origin', '--delete', branch);
  git(made, 'update-ref', '-d', `refs/remotes/origin/${branch}`);
  return made;
}

test('remove: takes a merged worktree whose branch on origin is gone, also when origin/master here is old', () => {
  const made = mergedAndPruned('claude/merged', '--no-ff', '-m', 'merged');
  const { status, said } = run('remove', 'claude/merged');
  assert.equal(status, 0, said);
  assert.ok(!existsSync(made));
});

test('remove: a squash merge is not recognised: refuses, says the way out, and that way out works', () => {
  const made = mergedAndPruned('claude/squashed', '--squash');
  refuses('claude/squashed', 'Not pushed yet: git push -u origin HEAD');
  refuses('claude/squashed', 'Already merged and its branch on origin is gone: a squash merge cannot be recognised');
  git(made, 'push', '-u', 'origin', 'HEAD');
  const { status, said } = run('remove', 'claude/squashed');
  assert.equal(status, 0, said);
  assert.ok(!existsSync(made));
});

test('remove: refuses a worktree that git has locked, with its links still in it', () => {
  assert.equal(run('make', 'claude/locked').status, 0);
  git(main, 'worktree', 'lock', join(root, 'web-claude-locked'));
  refuses('claude/locked', 'locked');
});

test('remove: refuses when it runs inside that worktree', () => {
  assert.equal(run('make', 'claude/inside').status, 0);
  const made = join(root, 'web-claude-inside');
  const { status, stderr } = spawnSync(process.execPath, ['scripts/worktree-remove.mjs', 'claude/inside'], { cwd: made, encoding: 'utf8' });
  assert.equal(status, 1, stderr);
  assert.ok(stderr.includes('runs inside it'), stderr);
  assert.ok(SETS.every((set) => isLink(join(made, set))));
});

test('make: a set that the main checkout does not have is installed, never a link to nothing', () => {
  renameSync(join(main, 'node_modules'), join(main, 'node_modules.away'));
  try {
    const { status, said } = run('make', 'claude/none');
    assert.equal(status, 0, said);
    assert.ok(said.includes(`node_modules: ${main} has none, so it is installed here`), said);
    assert.ok(existsSync(join(root, 'web-claude-none/node_modules/asked.txt')));
    assert.ok(!existsSync(join(main, 'node_modules')));
  } finally {
    renameSync(join(main, 'node_modules.away'), join(main, 'node_modules'));
  }
});
