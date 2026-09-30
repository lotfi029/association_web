// Linux cloud container only. Scopes the Kitchen-only accountant (kproof.kitchenaccountant@local) the way the API's
// scripts/kproof/proofs/finlib.mjs `scopeKitchenAccountant` does, through the API only, idempotently:
//   1. a per-user DENY of Finance.Funds.AllFunds, only if GET /api/employees/{id}/permissions/map doesn't already show
//      it as "Denied";
//   2. the user added to the Kitchen fund's access list, only if missing (PUT replaces the list, so the existing
//      members are kept);
//   3. the user logs in AGAIN (an override reaches the JWT only on the next login) and GET /api/finance/funds must
//      return the Kitchen fund only.
// Reuses the API repo's own client (scripts/lib/ams-client.mjs): passwords stay in this process's memory, 429s wait
// for Retry-After. Prints usernames and fund codes only.

import { join, resolve, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_DIR = resolve(process.env.AMS_API_DIR ?? join(HERE, '..', '..', '..', 'accosiation_api'));
const client = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'ams-client.mjs')).href);
const { call, findEmployee, fail, log, login, loginAdmin, requireEnv, run } = client;

const USER_NAME = 'kproof.kitchenaccountant';
const PERMISSION = 'Finance.Funds.AllFunds';

run(async () => {
  const users = JSON.parse(readFileSync(join(API_DIR, 'scripts', 'kproof', 'users.json'), 'utf8'));
  const def = users.users.find((u) => u.userName === USER_NAME) ?? fail(`users.json has no ${USER_NAME}`);
  const admin = await loginAdmin();
  const employee = (await findEmployee(admin, def)) ?? fail(`${USER_NAME} not found - run the API's cloud-seed-users.sh first`);

  const map = await call('GET', `/api/employees/${employee.id}/permissions/map`, { token: admin });
  const entry = map.permissions.find((p) => p.permission === PERMISSION);
  if (entry && entry.overrideState === 'Denied') {
    log(`exists  deny ${PERMISSION} for ${USER_NAME}`);
  } else {
    await call('POST', `/api/employees/${employee.id}/permissions/deny`, {
      token: admin,
      body: { permission: PERMISSION, reason: 'KPROOF: kitchen-fund-only accountant', expiresAt: null },
    });
    log(`created deny ${PERMISSION} for ${USER_NAME}`);
  }

  const funds = await call('GET', '/api/finance/funds', { token: admin });
  const kitchenFund = funds.find((f) => f.kind === 'Kitchen') ?? fail('no Kitchen fund');
  const access = await call('GET', `/api/finance/funds/${kitchenFund.id}/access`, { token: admin });
  if (access.some((a) => a.employeeId === employee.id)) {
    log(`exists  ${USER_NAME} in fund ${kitchenFund.code} access`);
  } else {
    await call('PUT', `/api/finance/funds/${kitchenFund.id}/access`, {
      token: admin,
      body: { employeeIds: [...access.map((a) => a.employeeId), employee.id] },
    });
    log(`created ${USER_NAME} in fund ${kitchenFund.code} access`);
  }

  // Log in again so the token carries the deny, then prove the fund scope.
  const res = await login(def.email, requireEnv('AMS_TEST_PASSWORD'));
  if (res.status !== 200) fail(`${USER_NAME}: login -> ${res.status}`);
  const token = res.data.accessToken;
  const seen = await call('GET', '/api/finance/funds', { token });
  const codes = seen.map((f) => `${f.code} (${f.kind})`);
  log(`${USER_NAME} GET /api/finance/funds -> ${seen.length} fund(s): ${codes.join(', ')}`);
  if (seen.length !== 1 || seen[0].id !== kitchenFund.id) fail(`${USER_NAME} sees ${codes.join(', ')}, expected the Kitchen fund only`);
  log('kitchen accountant scoped: Kitchen fund only');
});
