// CR-WEB (docs/CODE-REVIEW-2026-10.md §1–3): shared helpers for the cr<n>.mjs proofs.
//
// - psql: Windows + the `ams-modular-postgres` container (LOCAL) → `docker exec … psql`; otherwise `psql -h localhost
//   -p 5544` (the cloud layout, PGPASSWORD from the env). Database = AMS_CR_DB (default ams_modular).
// - Every fixture a proof writes is tagged `KPROOF-CR<n>-<tag>`; nothing is ever deleted (BR-007).

import { execFileSync } from 'node:child_process';

export const DB = process.env.AMS_CR_DB ?? process.env.AMS_KPROOF_DB ?? 'ams_modular';

function local() {
  if (process.platform !== 'win32') return false;
  try {
    return execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).split(/\r?\n/).includes('ams-modular-postgres');
  } catch {
    return false;
  }
}
const LOCAL = local();

/** One query, unaligned, tuples only; returns the trimmed text (rows separated by \n, columns by |). */
export function sql(q) {
  const args = ['-U', 'postgres', '-d', DB, '-AtX', '-c', q];
  const out = LOCAL
    ? execFileSync('docker', ['exec', 'ams-modular-postgres', 'psql', ...args], { encoding: 'utf8' })
    : execFileSync('psql', ['-h', 'localhost', '-p', '5544', ...args], { encoding: 'utf8', env: process.env });
  return out.trim();
}

export const sql1 = (q) => sql(q).split('\n')[0] ?? '';

/** The employee id behind a kproof login e-mail. */
export const employeeIdOf = (email) => sql1(`select "Id" from hr."AspNetUsers" where lower("Email") = lower('${email}') limit 1`);

/** The token pair this context's pages share (`ams.auth.tokens`). */
export async function storedTokens(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('ams.auth.tokens');
    return raw ? JSON.parse(raw) : null;
  });
}

/** Overwrites the stored pair (the same JSON the TokenStore writes). */
export async function writeTokens(page, tokens) {
  await page.evaluate((t) => localStorage.setItem('ams.auth.tokens', JSON.stringify(t)), tokens);
}

/** An access token the API rejects with a plain 401 (the signature's first character flipped — never the last one,
 * whose low bits are base64 padding) — the shape of an expired one. */
export function brokenAccessToken(token) {
  const i = token.lastIndexOf('.') + 1;
  return token.slice(0, i) + (token[i] === 'A' ? 'B' : 'A') + token.slice(i + 1);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
