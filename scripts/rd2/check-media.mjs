#!/usr/bin/env node
// RD2 (owner revision M1): util/media.ts must stay in step with the UNTOUCHED sidebar and the breakpoint mixins.
//   DESKTOP_QUERY = (min-width: <sidebar forced-rail max + 1>px); NARROW/PHONE = bp-narrow / bp-phone.
// Exit 1 on a mismatch. Run by the RD2 gates (PROGRESS RD2-*).
import { readFileSync } from 'node:fs';
const root = new URL('../../', import.meta.url).pathname;
const read = (p) => readFileSync(root + p, 'utf8');
const media = read('src/app/util/media.ts');
const sidebar = read('src/app/layout/shell/app-sidebar.ts');
const bp = read('src/styles/_breakpoints.scss');
const rail = /max-width:\s*(\d+)px\)\s*and\s*\(min-width:\s*(\d+)px/.exec(sidebar);
const q = (name) => new RegExp(`${name} = '([^']+)'`).exec(media)?.[1];
const want = {
  DESKTOP_QUERY: `(min-width: ${Number(rail[1]) + 1}px)`,
  NARROW_QUERY: `(max-width: ${/bp-narrow[\s\S]*?max-width:\s*(\d+)px/.exec(bp)[1]}px)`,
  PHONE_QUERY: `(max-width: ${/bp-phone[\s\S]*?max-width:\s*(\d+)px/.exec(bp)[1]}px)`,
};
let bad = 0;
for (const [k, v] of Object.entries(want)) {
  const got = q(k);
  console.log(`[check-media] ${k}: ${got} ${got === v ? '= ' : '≠ '}${v}`);
  if (got !== v) bad++;
}
process.exit(bad ? 1 : 0);
