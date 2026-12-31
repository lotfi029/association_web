// What the proofs of the notification center (ntf-*.mjs) share: the list, its text, and the morning.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR } from './api.mjs';
import { readUntil } from './login.mjs';

const { psqlText } = await import(pathToFileURL(join(API_DIR, 'scripts', 'lib', 'psql.mjs')).href);

/** One query on the stack's database, never another (`AMS_KPROOF_DB`). */
export const sql = (q) => psqlText(['-U', 'postgres', '-d', process.env.AMS_KPROOF_DB ?? 'ams_modular', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q]).trim();

/** A text as a person reads it: no direction marks, one space between words. */
export const spaces = (text) => text.replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();

/** The list that the bell opens. */
export const listWindow = (page) => page.getByRole('dialog', { name: 'الإشعارات', exact: true });

/** The morning of these kinds comes again: the day they were told on is moved back, and the check tells them once more. */
export async function morning(...kinds) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  const told = () => readUntil(async () => sql(`select count(*) from ntf."Mornings" where "Kind" in (${kinds}) and "ToldOn" = date '${today}'`), (n) => n === String(kinds.length), 40000);
  await told();
  sql(`update ntf."Mornings" set "ToldOn" = "ToldOn" - 1 where "Kind" in (${kinds})`);
  await told();
}
