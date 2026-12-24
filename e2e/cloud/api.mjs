// Linux cloud container only. In-memory API helper for live proofs and KPROOF data (UTF-8 JSON from node, never a
// shell argument). Tokens are cached per role in this process only; passwords come from the environment and are never
// printed. Built on the API repo's scripts/lib/ams-client.mjs (429 Retry-After handling).
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROLES } from './login.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// BS-W5a: the sibling clone is `association_api` (the old default was misspelt, like cloud-setup-web.sh before BS-W0).
export const API_DIR = resolve(process.env.AMS_API_DIR ?? join(HERE, '..', '..', '..', 'association_api'));
export const client = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'ams-client.mjs')).href);

const tokens = new Map();
/** A bearer token for `role` ('Admin' = admin@local, else a login key of ROLES), cached in memory. */
export async function tokenFor(role) {
  if (tokens.has(role)) return tokens.get(role);
  let token;
  if (role === 'admin@local') token = await client.loginAdmin();
  else {
    const res = await client.login(ROLES[role] ?? role, client.requireEnv('AMS_TEST_PASSWORD'));
    if (res.status !== 200) throw new Error(`${role}: login -> ${res.status}`);
    token = res.data.accessToken;
  }
  tokens.set(role, token);
  return token;
}

/** `api(role, method, path, body?)` -> { status, data } (never throws on a non-2xx). */
export async function api(role, method, path, body) {
  return client.request(method, path, { token: await tokenFor(role), body });
}

/** Like api() but throws unless the status is in `expected`. Returns data. */
export async function must(role, method, path, body, expected = [200, 201, 204]) {
  const r = await api(role, method, path, body);
  if (!expected.includes(r.status)) {
    const d = r.data && typeof r.data === 'object' ? `${r.data.title ?? ''} ${r.data.detail ?? ''} ${r.data.errors ? JSON.stringify(r.data.errors) : ''}` : '';
    throw new Error(`${role} ${method} ${path} -> ${r.status} ${d}`);
  }
  return r.data;
}

/** Leaves a KPROOF- internal stock issue as a draft of `role`'s, in a warehouse they may work in, dated `day` (Cairo). */
export async function draftIssue(role, reason, day) {
  const mine = await must(role, 'GET', '/api/inventory/warehouses/mine');
  const warehouse = mine.warehouses.find((w) => w.isActive && (mine.canOperateAll || w.canOperate));
  if (!warehouse) throw new Error(`${role}: no warehouse to draft in`);
  const header = {
    postingDate: day, sourceWarehouseId: warehouse.id, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: 'Internal',
    familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: `KPROOF-${reason}`, referenceNumber: null, notes: null,
  };
  return must(role, 'POST', '/api/inventory/stock-issues', { header, lines: null });
}

// `node e2e/cloud/api.mjs <Role> <METHOD> <path> [json-file]` prints the JSON reply (for contract checks).
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [role, method, path, file] = process.argv.slice(2);
  const { readFileSync } = await import('node:fs');
  const body = file ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  const r = await api(role, method, path, body);
  console.log(JSON.stringify({ status: r.status, data: r.data }, null, 1));
}
