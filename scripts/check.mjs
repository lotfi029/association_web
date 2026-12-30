// Every check that CI runs, in one command: `npm run check`. CI runs this file too, so add or remove a check here only.
// On Windows run it from Git Bash. On a computer short of memory: VITEST_MAX_WORKERS=2 npm run check
import { fileURLToPath } from 'node:url';
import { runChecks } from './lib/run-checks.mjs';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const bash = (script, ...args) => ['bash', `scripts/${script}`, ...args];
const node = (script) => ['node', `scripts/${script}`];
const ng = (...args) => ['node', 'node_modules/@angular/cli/bin/ng.js', ...args];

await runChecks({
  light: [
    { name: 'colours (hex)', run: bash('hex-gate.sh') },
    { name: 'dates', run: bash('date-gate.sh') },
    { name: 'English names', run: bash('nameen-gate.sh') },
    { name: 'resources', run: bash('resource-gate.sh') },
    { name: 'design system', run: bash('ds-gate.sh') },
    { name: 'the design-system gate itself', run: ['node', '--test', 'scripts/ds-gate.test.mjs'] },
    { name: 'the pages and exceptions of the browser check', run: ['node', '--test', 'e2e/cloud/rules/lists.test.mjs'] },
    { name: 'design-system page', run: node('ds-page-gate.mjs') },
    { name: 'removed inventory routes', run: node('inv3-route-gate.mjs') },
    { name: 'removed kitchen routes', run: node('kv2-route-gate.mjs') },
    { name: 'need lines', run: node('nwf-route-gate.mjs') },
    { name: 'secrets', run: bash('secret-grep.sh', '--ci') },
    { name: 'the worktree commands', run: ['node', '--test', 'scripts/worktree.test.mjs'] },
    { name: 'the deploy over ssh', run: ['node', '--test', 'scripts/deploy-ssh.test.mjs'] },
    { name: 'this command', run: ['node', '--test', 'scripts/lib/run-checks.test.mjs'] },
  ],
  heavy: [
    { name: 'lint', run: ng('lint') },
    { name: 'unit tests', run: ng('test', '--watch=false') },
    { name: 'build', run: ng('build', '--configuration', 'production') },
    // These two need Playwright and its Chromium: npm ci --prefix e2e/cloud, or AMS_CHROMIUM_PATH (e2e/cloud/rules.mjs).
    { name: 'the waiting of the browser proofs', run: ['node', '--test', 'e2e/cloud/login.test.mjs'] },
    { name: 'design rules in a browser', run: ['node', 'e2e/cloud/rules.mjs'], needs: 'build' },
  ],
  ciOnly: ['the production image'],
});
