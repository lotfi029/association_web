// W0 (docs/WEB-CHAIN-PLAN.md §3 W0.3): the API ↔ web contract inventory, written to docs/WEB-CHAIN-CONTRACTS.md.
//
//   node scripts/contract-inventory.mjs [--api ../accosiation_api] [--openapi http://localhost:5280/openapi/v1.json]
//
// - Routes: the running API's OpenAPI document (every mapped method + path; `/health` and `/openapi` excluded).
// - Permission and contract file: the endpoint source (`src/Modules/*/*.Infrastructure/Endpoints/*.cs`). Each
//   `.MapGet/Post/Put/Delete/Patch("template"` is joined to a `MapGroup("prefix")` of the same file so that
//   prefix + template is an OpenAPI path; its permission is the first `.RequirePermission(...)` /
//   `.RequireAnyPermission(...)` before the next Map call; its contract file is the `*.Contracts` file that declares
//   the first query/command/request record named in the handler's generic arguments.
// - Web usage: every '/api/...' string literal in `src/` whose nearest preceding call is `.get/.post/.put/.delete/
//   .patch(` (or `method: 'X'`); `${...}` segments match any route parameter.
// - Status: `used`, else the session that builds it (SESSION_RULES), else `not for the web` with the reason.
// Exits 1 if a route has no permission and isn't anonymous, or if a non-finance/finance count differs from the plan.

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
};
const API = resolve(arg('--api', join(WEB, '..', 'accosiation_api')));
const OPENAPI = arg('--openapi', 'http://localhost:5280/openapi/v1.json');
const OUT = join(WEB, 'docs', 'WEB-CHAIN-CONTRACTS.md');

const walk = (dir, pred, acc = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === 'bin' || name === 'obj' || name === 'node_modules') continue;
      walk(p, pred, acc);
    } else if (pred(p)) acc.push(p);
  }
  return acc;
};
const norm = (path) => path.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '') || '/';

// ---- 1. routes from OpenAPI -------------------------------------------------------------------------------------
const spec = await (await fetch(OPENAPI)).json();
const routes = [];
for (const [path, ops] of Object.entries(spec.paths)) {
  if (!path.startsWith('/api/')) continue;
  for (const method of Object.keys(ops)) routes.push({ method: method.toUpperCase(), path, key: `${method.toUpperCase()} ${norm(path)}` });
}

// ---- 2. contracts index (record name → file) --------------------------------------------------------------------
const contractFiles = walk(join(API, 'src'), (p) => p.endsWith('.cs') && /\.Contracts[\\/]/.test(p));
const recordFile = new Map();
for (const file of contractFiles) {
  for (const m of readFileSync(file, 'utf8').matchAll(/\b(?:record|class|enum)\s+(?:struct\s+)?([A-Z]\w*)/g)) {
    if (!recordFile.has(m[1])) recordFile.set(m[1], relative(API, file).replaceAll('\\', '/'));
  }
}

// ---- 3. endpoint source → permission + contract per (method, path) ----------------------------------------------
const endpointFiles = walk(join(API, 'src'), (p) => /Endpoints[\\/][^\\/]+\.cs$/.test(p) || /Endpoints\.cs$/.test(p));
const fromSource = new Map();
const balanced = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
  }
  return '';
};
const routeKeys = new Set(routes.map((r) => r.key));
for (const file of endpointFiles) {
  const text = readFileSync(file, 'utf8');
  const prefixes = [...text.matchAll(/MapGroup\(\s*"([^"]*)"/g)].map((m) => m[1]);
  // nested groups: allow prefix + prefix combinations (the fallback when the receiver can't be resolved)
  const all = new Set(['', ...prefixes]);
  for (const a of prefixes) for (const b of prefixes) if (!b.startsWith('/api')) all.add(a + b);
  // receiver variable -> prefix: `x = app.MapGroup("p")`, `x = y.MapGroup("q")` (nested), and
  // `MapX(app.MapGroup("p"))` + `void MapX(RouteGroupBuilder x)` (a group handed to a helper method).
  const varPrefix = new Map();
  for (const m of text.matchAll(/(\w+)\s*=\s*(\w+)\.MapGroup\(\s*"([^"]*)"/g)) {
    varPrefix.set(m[1], (varPrefix.get(m[2]) ?? '') + m[3]);
  }
  for (const m of text.matchAll(/(\w+)\(\s*(\w+)\.MapGroup\(\s*"([^"]*)"/g)) {
    const param = text.match(new RegExp(`void\\s+${m[1]}\\(\\s*RouteGroupBuilder\\s+(\\w+)`));
    if (param) varPrefix.set(`${m[1]}:${param[1]}`, (varPrefix.get(m[2]) ?? '') + m[3]);
  }
  const methodAt = (index) => {
    const decls = [...text.slice(0, index).matchAll(/void\s+(\w+)\(\s*RouteGroupBuilder\s+(\w+)/g)];
    return decls.at(-1);
  };
  const maps = [...text.matchAll(/(\w+)\s*\.Map(Get|Post|Put|Delete|Patch)\(\s*"([^"]*)"/g)].map((m) => {
    const receiver = m[1];
    const decl = methodAt(m.index);
    const prefix = varPrefix.get(receiver) ?? (decl && decl[2] === receiver ? varPrefix.get(`${decl[1]}:${receiver}`) : undefined);
    return Object.assign([m[0], m[2], m[3]], { index: m.index, prefix });
  });
  maps.forEach((m, i) => {
    const method = m[1].toUpperCase();
    const end = i + 1 < maps.length ? maps[i + 1].index : text.length;
    const body = text.slice(m.index, end);
    let permission = null;
    const req = body.match(/\.Require(Any)?Permission\(/);
    if (req) {
      const args = balanced(body, req.index + req[0].length - 1);
      permission = (req[1] ? 'any of ' : '') + args.replace(/\s+/g, ' ').trim();
    } else if (/AllowAnonymous/.test(body)) permission = 'anonymous';
    else if (/RequireAuthorization\(\)/.test(body)) permission = 'authenticated';
    let contract = null;
    for (const t of body.matchAll(/\b([A-Z]\w*(?:Query|Command|Request|Result|Item|Detail|Summary|Report|Row|Dto))\b/g)) {
      if (recordFile.has(t[1])) {
        contract = recordFile.get(t[1]);
        break;
      }
    }
    const join2 = (p) => `${method} ${norm(p + (m[2] === '/' && p ? '' : m[2]))}`;
    const candidates = m.prefix !== undefined ? [join2(m.prefix)] : [...all].map(join2);
    const hit = candidates.find((k) => routeKeys.has(k));
    if (hit && !fromSource.has(hit)) fromSource.set(hit, { permission, contract, file: relative(API, file).replaceAll('\\', '/') });
  });
}

// ---- 4. web usage -------------------------------------------------------------------------------------------------
const webFiles = walk(join(WEB, 'src'), (p) => p.endsWith('.ts') && !p.endsWith('.spec.ts'));
const used = new Map(); // key -> [files]
const usedAnyMethod = new Map();
const dynamicTails = new Map(); // norm(prefix) -> files using `prefix/${x}` as a whole last segment
const quoted = new Set(); // every quoted string in the web source (a registry's `path: 'fund-statement'`)
for (const file of webFiles) {
  let text = readFileSync(file, 'utf8');
  // W11: `${this.base}/…` — a client's `readonly base = '/api/…'` substituted into its own template literals.
  const bases = Object.fromEntries([...text.matchAll(/readonly\s+(\w+)\s*=\s*'(\/api\/[^']*)'/g)].map((b) => [b[1], b[2]]));
  text = text.replace(/`\$\{this\.(\w+)\}/g, (all, name) => (bases[name] ? `\`${bases[name]}` : all));
  for (const q of text.matchAll(/'([a-z][a-z0-9-]*)'/g)) quoted.add(q[1]);
  for (const m of text.matchAll(/(['`])(\/api\/[^'`]*)\1/g)) {
    const tail = m[2].split('?')[0].match(/^(.*)\/\$\{\w+\}$/);
    if (tail) {
      const k = norm(tail[1]);
      if (!dynamicTails.has(k)) dynamicTails.set(k, new Set());
      dynamicTails.get(k).add(relative(WEB, file).replaceAll('\\', '/'));
    }
    const before = text.slice(Math.max(0, m.index - 400), m.index);
    const calls = [...before.matchAll(/\.(get|post|put|delete|patch)\s*(?:<[^();]*>)?\s*\(\s*$|method:\s*'(GET|POST|PUT|DELETE|PATCH)'/gi)];
    const last = calls.at(-1);
    const path = m[2].split('?')[0].replace(/\$\{[^}]*\}/g, '{}');
    const rel = relative(WEB, file).replaceAll('\\', '/');
    const direct = before.match(/\.(get|post|put|delete|patch)\s*(?:<[^();]*>)?\s*\(\s*$/i);
    const method = (direct?.[1] ?? last?.[1] ?? last?.[2])?.toUpperCase();
    const target = method ? used : usedAnyMethod;
    const key = method ? `${method} ${norm(path)}` : norm(path);
    if (!target.has(key)) target.set(key, new Set());
    target.get(key).add(rel);
  }
}
const isUsed = (r) => {
  const n = norm(r.path);
  if (used.has(r.key)) return [...used.get(r.key)];
  if (usedAnyMethod.has(n)) return [...usedAnyMethod.get(n)];
  // a literal ending in a parameter, e.g. `/api/x/${id}` matches `/api/x/{id}` (done by norm) — also `${base}/y`
  // W11: `/api/finance/reports/${path}` with the segment named in a registry (`path: 'fund-statement'`) — the route's
  // literal last segment is used when the prefix is called with a variable tail and the segment is a quoted string.
  const last = r.path.match(/^(.*)\/([a-z][a-z0-9-]*)$/);
  if (last && dynamicTails.has(norm(last[1])) && quoted.has(last[2])) return [...dynamicTails.get(norm(last[1]))];
  return null;
};

// ---- 5. session / not-for-web rules --------------------------------------------------------------------------------
const SESSION_RULES = [
  // R2W0 (Finance rev. 2, docs/FINANCE-R2-WEB-PLAN.md §3): the step that builds each rev. 2 route. First match wins.
  [/^\w+ \/api\/finance\/reports\/position/, 'R2W8'],
  [/^\w+ \/api\/finance\/payroll/, 'R2W8'],
  [/^\w+ \/api\/finance\/loans\/fund-summary/, 'R2W8'],
  [/^\w+ \/api\/finance\/assets/, 'R2W7'],
  [/^\w+ \/api\/finance\/entries/, 'R2W6'],
  [/^\w+ \/api\/finance\/loans\/(dashboard|\{\}\/contacts|\{\}\/write-off|collections\/\{\}\/review)/, 'R2W5'],
  [/^\w+ \/api\/finance\/loans\/\{\}\/collections/, 'R2W4'],
  [/^(POST|PUT) \/api\/finance\/loans(\/\{\})?$|^POST \/api\/finance\/loans\/\{\}\/(approve|cancel|payout)$/, 'R2W3'],
  [/^\w+ \/api\/finance\/(loans|borrowers)/, 'R2W2'],
  [/^GET \/api\/finance\/lookups\/employees/, 'WA'],
  [/^\w+ \/api\/finance\/(funds|accounts|categories|settings|dashboard|lookups)/, 'W8'],
  [/^\w+ \/api\/finance\/(transactions|incomes|expenses|transfers|approvals)/, 'W9'],
  [/^\w+ \/api\/finance\/(sponsorships|sponsors|beneficiaries)/, 'W10'],
  [/^\w+ \/api\/finance\/(reconciliations|reports)/, 'W11'],
  [/^\w+ \/api\/suppliers\/lookup/, 'W0'],
  [/^\w+ \/api\/meal-distributions\/\{\}\/allocations/, 'W1'],
  [/^\w+ \/api\/supplier-products/, 'W1'],
  [/^\w+ \/api\/(inventory\/)?distributions\/(sources|available-stock)/, 'W2'],
  [/^\w+ \/api\/production-orders\/\{\}\/(release|re-request)/, 'W3'],
  [/^\w+ \/api\/production-plans/, 'W3'],
  [/^\w+ \/api\/(kitchen-stores|inventory\/kitchen-stores)/, 'W4'],
  [/^\w+ \/api\/kitchens\/(staff-dashboard|staff)/, 'W4'],
  [/^\w+ \/api\/kitchen\/staff/, 'W4'],
  [/staff-dashboard|staff\/by-employee/, 'W4'],
  [/^\w+ \/api\/production-orders\/\{\}\/request-materials/, 'W5'],
  [/^\w+ \/api\/production-requests/, 'W5'],
  [/^\w+ \/api\/meals\/\{\}\/(availability|sponsor)/, 'W5'],
  [/purchase-orders/, 'W5'],
  [/^\w+ \/api\/kitchen\/seasons/, 'W6'],
  [/^\w+ \/api\/kitchen\/meals\/\{\}\/availability/, 'W5'],
  [/^\w+ \/api\/kitchen\/production-requests/, 'W5'],
  [/^PUT \/api\/production-orders\/\{\}\/sponsor/, 'W5'],
  [/^POST \/api\/production-orders\/re-request/, 'W3'],
  [/^\w+ \/api\/kitchen\/reports\/(production|production-plan|season|meals-by-sponsor)/, 'W6'],
  [/\/reports\/(production|production-plan|season|meals-by-sponsor)/, 'W6'],
  [/meal-cost|batch-money/, 'W7'],
];
const NOT_FOR_WEB = [
  [/^GET \/api\/me$/, 'diagnostic echo of the caller id (Program.cs); the web reads the JWT'],
  [/^GET \/api\/employees\/me$/, 'no self-profile screen in prototype v3.5'],
  [/^GET \/api\/(job-titles|contract-types)\/\{\}$/, 'the list row carries every field the edit form needs'],
  [/^GET \/api\/finance\/loans\/\{\}\/statement$/, 'R2W2: the loan page and its print read `GET /loans/{id}` (the same schedule, payments and figures)'],
];
// R2W9 (N8): the reads the web uses only because the API target lacks a rev. 2 read (`data/finance/r2-baseline.ts`).
// Each is temporary: it goes when the API serves the read it stands in for (PROGRESS «R2W-FU»).
const TEMPORARY_FALLBACKS = [
  ['A-1', 'links on transaction rows', 'GET /api/finance/categories?includeInactive=true', 'the row badge «قرض / تسوية / رواتب / شراء أصل» from the category kind (`CategoryKindStore`), no link back'],
  ['A-2', 'GET /loans/pending (+ /count)', 'GET /api/finance/loans?lifecycle=AwaitingApproval · GET /api/finance/entries?template=Forgive&status=Pending', '«تنتظر اعتمادك»: concurrent loans + write-offs; `lnAppr` = the sum of their `X-Total-Count`; payouts and collections stay in «الاعتمادات»'],
  ['A-2', '(collection review)', 'GET /api/finance/transactions?needsReview=true&type=Income', '«تمت المراجعة»: the needs-review incomes whose category kind is LoanRepayment'],
  ['A-3', 'GET /loans/collections', '—', 'no «التحصيلات» tab'],
  ['A-4', 'GET /assets/purchase-candidates', 'GET /api/finance/transactions/{id}', '«من مشتريات معتمدة» only through «سجّل الأصل» on the expense'],
  ['A-5', 'GET /payroll/{id}/accounts', 'GET /api/finance/lookups/accounts?fundId=', 'payroll step 2: the balance without pending outflows («الرصيد لا يشمل المصروفات المعلقة»)'],
  ['A-6', 'employee lookup for the Accountant', '—', '«نقل عهدة» only with Funds.AssignAccess | Accounts.Manage; the Accountant sees the custodian read-only'],
  ['I-1', 'POST /loans/opening', '—', 'no «قرض قائم» action'],
  ['I-5', 'CoverageLineItem.PaidBefore', '—', 'the server sentence as sent'],
];
// Web calls whose path is built from a variable (`/api/${resource}` in lookup-api.service.ts), listed by hand.
const DYNAMIC_USES = [
  [/^(GET|POST) \/api\/(job-titles|contract-types)$|^PUT \/api\/(job-titles|contract-types)\/\{\}$/, 'src/app/features/lookups/services/lookup-api.service.ts'],
];
const sessionOf = (key) => SESSION_RULES.find(([re]) => re.test(key))?.[1] ?? null;

// ---- 6. rows + checks ------------------------------------------------------------------------------------------------
const rows = routes
  .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
  .map((r) => {
    const src = fromSource.get(r.key) ?? {};
    const dyn = DYNAMIC_USES.find(([re]) => re.test(r.key));
    const files = isUsed(r) ?? (dyn ? [dyn[1]] : null);
    const nfw = NOT_FOR_WEB.find(([re]) => re.test(r.key));
    const status = files ? 'used' : nfw ? `not for the web: ${nfw[1]}` : sessionOf(r.key) ? `to build (${sessionOf(r.key)})` : 'to review';
    return { ...r, permission: src.permission ?? '—', contract: src.contract ?? '—', endpointFile: src.file ?? '—', status, webFiles: files ?? [] };
  });

const moduleOf = (p) => {
  const s = p.split('/')[2];
  if (s === 'finance') return 'Finance';
  if (/^(auth|employees|departments|leaves|leave-types|roles|permissions|lookups|policies|settings|job-titles|contract-types|password-policy|access-policy)$/.test(s)) return 'HR / Identity';
  return 'Inventory / Suppliers / Beneficiaries / Kitchen';
};
const count = (pred) => rows.filter(pred).length;
const finance = count((r) => r.path.startsWith('/api/finance'));
const summary = {
  total: rows.length,
  finance,
  used: count((r) => r.status === 'used'),
  toBuild: count((r) => r.status.startsWith('to build')),
  notForWeb: count((r) => r.status.startsWith('not for')),
  toReview: count((r) => r.status === 'to review'),
  noPermission: rows.filter((r) => r.permission === '—').map((r) => `${r.method} ${r.path}`),
};

const bySession = {};
for (const r of rows) {
  const m = r.status.match(/^to build \((\w+)\)/);
  if (m) bySession[m[1]] = (bySession[m[1]] ?? 0) + 1;
}

const esc = (s) => String(s).replaceAll('|', '\\|');
let md = `# Web chain: API ↔ web contract inventory

Generated by \`node scripts/contract-inventory.mjs\` (W0) from the running API's OpenAPI document, the API endpoint
source (permission, contract file) and the web's \`/api/...\` literals. **Do not edit by hand** — re-run the script.

API: \`${relative(WEB, API)}\` @ ${process.env.API_COMMIT ?? '(commit not given)'}.

## Summary

| Item | Count |
|---|---|
| API routes (method + path, \`/api/**\`) | ${summary.total} |
| of which Finance (\`/api/finance/**\`) | ${summary.finance} |
| used by the web | ${summary.used} |
| to build (a named session) | ${summary.toBuild} |
| not for the web | ${summary.notForWeb} |
| to review | ${summary.toReview} |

To build, per session: ${Object.entries(bySession).sort().map(([k, v]) => `${k} ${v}`).join(', ') || '—'}.

`;
for (const mod of ['HR / Identity', 'Inventory / Suppliers / Beneficiaries / Kitchen', 'Finance']) {
  const list = rows.filter((r) => moduleOf(r.path) === mod);
  md += `## ${mod} (${list.length})\n\n| Method | Route | Permission | Contract | Web status |\n|---|---|---|---|---|\n`;
  for (const r of list) {
    md += `| ${r.method} | \`${esc(r.path)}\` | ${esc(r.permission)} | ${r.contract === '—' ? '—' : `\`${esc(r.contract)}\``} | ${esc(r.status)} |\n`;
  }
  md += '\n';
}
md += `## Temporary fallback reads (Finance rev. 2 — until the API serves the read)\n\nEach row is **temporary** (N8): the web uses the existing read only because the target API lacks the one named; remove the fallback when \`r2-baseline.ts\` flips.\n\n| Item | Missing read | Fallback read used | Effect |\n|---|---|---|---|\n`;
for (const [id, missing, fallback, effect] of TEMPORARY_FALLBACKS) md += `| ${id} | ${esc(missing)} | ${esc(fallback)} | ${esc(effect)} — **temporary** |\n`;
md += '\n';
writeFileSync(OUT, md);
console.log(JSON.stringify({ ...summary, bySession }, null, 2));
if (summary.noPermission.length) {
  console.error(`routes with no permission found in source: ${summary.noPermission.length}`);
}
