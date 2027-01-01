// Makes a git worktree that is ready to work in: `npm run worktree:make <branch>`. It is made beside the main checkout, from the newest
// origin/master, and both package sets are links to the main checkout's. Remove it with `npm run worktree:remove <branch>` only.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SETS = ['', 'e2e/cloud'];

const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const git = (...args) => {
  const { status, stdout } = spawnSync('git', args, { cwd: fileURLToPath(new URL('..', import.meta.url)), encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (status !== 0) stop(`git ${args[0]} failed, so the worktree is not ready.`);
  return stdout;
};

const branch = process.argv[2];
if (!branch || branch.startsWith('-')) stop('Usage: npm run worktree:make <branch>');

// The first worktree in git's list is always the main checkout.
const main = resolve(git('worktree', 'list', '--porcelain').split('\n')[0].slice('worktree '.length));
const made = join(dirname(main), `${basename(main)}-${branch.replaceAll('/', '-')}`);

git('fetch', 'origin', '+refs/heads/master:refs/remotes/origin/master');
// It follows origin/master until its first `git push -u`: worktree:remove needs an upstream to see what is not pushed.
git('worktree', 'add', '--track', '-b', branch, made, 'origin/master');

/** A file without its line endings: git on Windows may write CRLF in the new worktree where the main checkout still has LF. */
const text = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');

/** Why the set of `dir` cannot be the main checkout's; nothing when it can. */
function whyInstall(dir) {
  for (const name of ['package.json', 'package-lock.json']) {
    if (text(join(main, dir, name)) !== text(join(made, dir, name))) return `${posix.join(dir, name)} is not the same as in ${main}`;
  }
  return existsSync(join(main, dir, 'node_modules')) ? '' : `${main} has none`;
}

for (const dir of SETS) {
  const set = posix.join(dir, 'node_modules');
  const why = whyInstall(dir);
  if (why) {
    console.log(`${set}: ${why}, so it is installed here (npm ci)`);
    // `--prefix .` holds npm to this folder, whatever `npm run` has put in the environment. On Windows npm is a .cmd file, which needs a shell.
    const { status } = spawnSync('npm', ['ci', '--prefix', '.'], { cwd: join(made, dir), stdio: 'inherit', shell: process.platform === 'win32' });
    if (status !== 0) stop(`npm ci failed, so the worktree is not ready. To take it away: npm run worktree:remove ${branch}`);
    continue;
  }
  // A junction on Windows, which needs no special right there; elsewhere the type is ignored and it is a symlink.
  symlinkSync(join(main, set), join(made, set), 'junction');
  console.log(`${set}: linked to ${join(main, set)}`);
}
console.log(`Ready: ${made}`);
