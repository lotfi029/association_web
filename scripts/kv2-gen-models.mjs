// KW0: C# Kitchen.Contracts records -> TS interfaces (src/app/data/kitchen/models/kv2.model.ts).
//   node scripts/kv2-gen-models.mjs ../association_api/src/Modules/Kitchen/Kitchen.Contracts
// C# Kitchen.Contracts records -> TS interfaces (Events/ skipped: integration events never reach the web - REVIEW-2026-12 M5) (records that are commands/queries become request bodies only when named *Command; queries skipped).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (f === 'obj' || f === 'bin' || f === 'Events') continue; statSync(p).isDirectory() ? walk(p) : p.endsWith('.cs') && files.push(p); } };
walk(root);
const map = (t) => {
  t = t.trim();
  let opt = false;
  if (t.endsWith('?')) { opt = true; t = t.slice(0, -1); }
  let m;
  let r;
  if ((m = t.match(/^IReadOnlyList<(.+)>$/)) || (m = t.match(/^List<(.+)>$/)) || (m = t.match(/^IEnumerable<(.+)>$/))) r = `readonly ${wrap(map(m[1]).t)}[]`;
  else if ((m = t.match(/^IReadOnlyDictionary<([^,<>]+),\s*(.+)>$/))) r = `Readonly<Record<string, ${map(m[2]).t}>>`;
  else if (['Guid', 'string', 'DateOnly', 'DateTime', 'DateTimeOffset', 'TimeOnly'].includes(t)) r = 'string';
  else if (['int', 'long', 'decimal', 'double', 'short', 'byte'].includes(t)) r = 'number';
  else if (t === 'bool') r = 'boolean';
  else r = t;
  return { t: opt ? `${r} | null` : r, opt };
};
const wrap = (s) => (s.includes('|') ? `(${s})` : s);
const out = [];
for (const f of files) {
  const s = readFileSync(f, 'utf8').replace(/\/\/\/.*$/gm, '');
  const re = /public sealed record (\w+)(?:<[^>]+>)?\s*\(([\s\S]*?)\)\s*(?::\s*([^;{]+))?[;{]/g;
  let m;
  while ((m = re.exec(s))) {
    const [, name, params, base] = m;
    if (/Query$/.test(name) || /byte\[\]/.test(params) || /File$/.test(name)) continue;
    if (/^(ICommand|IQuery)/.test((base ?? '').trim()) && !/Command$/.test(name)) continue;
    const parts = [];
    let depth = 0, cur = '';
    for (const ch of params) { if (ch === '<') depth++; if (ch === '>') depth--; if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch; }
    if (cur.trim()) parts.push(cur);
    const fields = parts.map((p) => p.trim().replace(/\s*=\s*[^,]+$/, '')).filter(Boolean).map((p) => {
      const i = p.lastIndexOf(' ');
      const type = p.slice(0, i).trim(), n = p.slice(i + 1).trim();
      return `  readonly ${n[0].toLowerCase()}${n.slice(1)}: ${map(type).t};`;
    });
    // Members in the record body (an init property or a computed one) are serialized too.
    if (m[0].endsWith('{')) {
      let d = 1, j = re.lastIndex;
      while (j < s.length && d > 0) { if (s[j] === '{') d++; else if (s[j] === '}') d--; j++; }
      const body = s.slice(re.lastIndex, j - 1);
      for (const b of body.matchAll(/public\s+([\w<>?,\s\[\]]+?)\s+(\w+)\s*(?:\{\s*get|=>)/g)) {
        fields.push(`  readonly ${b[2][0].toLowerCase()}${b[2].slice(1)}: ${map(b[1]).t};`);
      }
    }
    out.push(`/** ${f.slice(root.length + 1)} */\nexport interface ${name} {\n${fields.join('\n')}\n}\n`);
  }
}
console.log(out.join('\n'));
