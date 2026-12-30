// Takes a worktree away: `npm run worktree:remove <branch>`, or its folder in place of the branch. The links to the shared package sets go
// first, as links, so nothing can be deleted through them. The branch itself stays.
import { spawnSync } from 'node:child_process';
import { lstatSync, unlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SETS = ['node_modules', 'e2e/cloud/node_modules'];

const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const git = (cwd, ...args) => {
  const { status, stdout, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: status === 0, out: stdout, error: stderr };
};

const asked = process.argv[2];
if (!asked || asked.startsWith('-')) stop('Usage: npm run worktree:remove <branch>');

const list = git(fileURLToPath(new URL('..', import.meta.url)), 'worktree', 'list', '--porcelain');
if (!list.ok) stop(list.error);
const [main, ...others] = list.out.trim().split('\n\n').map((block) => {
  const lines = block.split('\n');
  return { path: resolve(lines[0].slice('worktree '.length)), lines };
});
const found = others.find(({ path, lines }) => lines.includes(`branch refs/heads/${asked}`) || path === resolve(asked));
if (!found) stop(`No worktree has the branch or the folder ${asked}. See: git worktree list`);

const links = SETS.filter((set) => lstatSync(join(found.path, set), { throwIfNoEntry: false })?.isSymbolicLink());

const refuse = (why) => stop(`${found.path} stays as it is: ${why}`);
if (found.lines.some((line) => /^locked\b/.test(line))) refuse('git has it locked. See: git worktree unlock');
// Windows cannot delete the folder a command runs in, and by then the links would be gone.
if (`${process.cwd()}${sep}`.startsWith(`${found.path}${sep}`)) refuse(`the command runs inside it. Run it from ${main.path}`);
const status = git(found.path, 'status', '--porcelain', '--untracked-files=all');
if (!status.ok) refuse(status.error);
// The links themselves are not work: git lists one as a new file where .gitignore names only a folder.
const work = status.out.split('\n').filter((line) => line && !links.some((set) => line === `?? ${set}`));
if (work.length) refuse(`it has uncommitted work.\n${work.join('\n')}`);
const upstream = git(found.path, 'rev-parse', '--abbrev-ref', '@{upstream}');
if (upstream.ok) {
  const ahead = git(found.path, 'rev-list', '--count', '@{upstream}..HEAD');
  if (!ahead.ok) refuse(ahead.error);
  if (ahead.out.trim() !== '0') refuse(`it has ${ahead.out.trim()} commit(s) not pushed to ${upstream.out.trim()}. Push first: git push -u origin HEAD`);
} else {
  // Never pushed, or merged and its branch on origin is gone. Nothing is lost when master has every commit of it.
  const fetched = git(found.path, 'fetch', 'origin', '+refs/heads/master:refs/remotes/origin/master');
  if (!fetched.ok) refuse(`its branch has no upstream, and origin/master could not be read to see if it is merged.\n${fetched.error}`);
  if (!git(found.path, 'merge-base', '--is-ancestor', 'HEAD', 'origin/master').ok) {
    refuse(`its branch has no upstream, and origin/master does not have all of its commits.
- Not pushed yet: git push -u origin HEAD
- Already merged and its branch on origin is gone: a squash merge cannot be recognised here. Push the branch again in the same way.
Run the push in ${found.path}, then this command again: it removes the worktree. A branch pushed again can then be deleted on origin.`);
  }
}

// `unlink` takes away a link or a junction and fails on a real folder, so it can never reach the shared files.
for (const set of links) unlinkSync(join(found.path, set));
const removed = git(main.path, 'worktree', 'remove', found.path);
if (!removed.ok) stop(`The links are gone, but git could not remove ${found.path}:\n${removed.error}`);
console.log(`Removed: ${found.path}`);
