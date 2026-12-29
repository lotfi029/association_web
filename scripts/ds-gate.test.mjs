// The design-system gate is tested itself: in a folder of its own, one good file passes, and each thing it forbids is written once and must
// be found.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(join(tmpdir(), 'ds-gate-'));
after(() => rmSync(root, { recursive: true, force: true }));
const put = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
cpSync(fileURLToPath(new URL('ds-gate.sh', import.meta.url)), join(root, 'scripts/ds-gate.sh'), { recursive: true });

const PART = 'src/app/ui/part/part.scss';
const MOVED = 'src/app/features/moved/page.html';
const GOOD = '.part { height: var(--ctl-h); padding: 4px 48px; margin-bottom: -1px; font-size: var(--fs-body); font-weight: 700 }\n';

/** What the gate says about the good files with `files` written over them. */
function gate(files = {}) {
  rmSync(join(root, 'src'), { recursive: true, force: true });
  const all = {
    [PART]: GOOD, [MOVED]: '<ams-button>حفظ</ams-button>\n', 'src/app/ui/part/part.html': '<button type="button"></button>\n', 'src/app/layout/shell.html': '<button type="button"></button>\n',
    'src/styles/_tokens.scss': ':root { --accent: #0e7c86; --fs-body: 14px; --s8: 48px; --ctl-h: 38px }\n', 'src/styles.scss': '', ...files,
  };
  for (const [path, text] of Object.entries(all)) put(path, text);
  const { status, stdout, stderr } = spawnSync('bash', ['scripts/ds-gate.sh'], { cwd: root, encoding: 'utf8' });
  assert.equal(stderr, '');
  return { status, rules: [...new Set([...stdout.matchAll(/^\[([a-z-]+)\]/gm)].map((m) => m[1]))] };
}

test('the good files pass', () => assert.deepEqual(gate(), { status: 0, rules: [] }));
test('a mark and the box of a checkbox may be small', () => assert.deepEqual(gate({ [PART]: '.part {\n  cursor: pointer;\n  i {\n    height: 18px;\n  }\n  input[type="checkbox"] {\n    height: 18px;\n  }\n}' }).rules, []));

for (const [rule, what, files] of [
  ['colour', 'a colour that is not a token', { [PART]: '.part { color: #0b3f52 }' }],
  ['named-colour', 'a named colour', { [PART]: '.part { color: red }' }],
  ['font-size', 'a size in px', { [PART]: '.part { font-size: 14px }' }],
  ['font-size', 'a size in em', { [PART]: '.part { font-size: 0.9em }' }],
  ['font-scale', 'a name outside the scale', { 'src/styles/_tokens.scss': ':root { --fs-desc: 15px }' }],
  ['spacing', '20px, which is not in the scale', { [PART]: '.part { padding: 20px }' }],
  ['spacing', 'the second declaration of a line', { [PART]: '.part { gap: 8px; padding: 0 6px }' }],
  ['spacing-scale', 'a name of a space outside the scale', { 'src/styles/_tokens.scss': ':root { --s4: 14px }' }],
  ['control-height', 'a height of 36px', { [PART]: '.part { height: 36px }' }],
  ['control-height', 'a least height of 44px', { [PART]: '.part { min-height: 44px }' }],
  ['control-height', 'a button of 22px', { [PART]: '.part button {\n  height: 22px;\n}' }],
  ['control-height', 'something of 18px that is pressed', { [PART]: '.part {\n  &__x {\n    min-height: 18px;\n    cursor: pointer;\n  }\n}' }],
  ['weight', 'a weight of 600', { [PART]: '.part { font-weight: 600 }' }],
  ['physical-side', 'a left margin', { [PART]: '.part { margin-left: 8px }' }],
  ['plain-button', 'a plain button in a page', { [MOVED]: '<button type="button">حفظ</button>' }],
  ['inline-style', 'a style in a page', { [MOVED]: '<p style="color: inherit"></p>' }],
  ['any', 'any in a page', { [MOVED]: '<p (click)="pick($any($event))"></p>' }],
]) test(`fails on ${what}`, () => assert.deepEqual(gate(files), { status: 1, rules: [rule] }));

for (const path of ['src/app/core/nav/part.ts', 'src/app/data/finance/part.ts', 'src/app/util/part.ts', 'src/app/app.html', 'src/app/window-host.ts', 'src/app/made-today/part.html', 'src/index.html', 'src/main.ts', 'src/styles/_list.scss', 'src/styles.scss']) {
  test(`reads ${path}`, () => assert.deepEqual(gate({ [path]: '<p class="x">.x { margin-left: 8px }</p>\n' }), { status: 1, rules: ['physical-side'] }));
}

test('a folder made today follows every rule, and no list of what waits excuses it', () => {
  const folder = 'src/app/features/made-today';
  const page = { [`${folder}/page.html`]: '<button type="button">حفظ</button>', [`${folder}/page.scss`]: '.page { padding: 20px }' };
  for (const much of ['nothing', 'first-rules']) {
    assert.deepEqual(gate({ ...page, 'scripts/ds-gate-later.txt': `${much} ${folder}\n` }), { status: 1, rules: ['spacing', 'plain-button'] });
  }
  rmSync(join(root, 'scripts/ds-gate-later.txt'));
  assert.deepEqual(gate(page), { status: 1, rules: ['spacing', 'plain-button'] });
});
