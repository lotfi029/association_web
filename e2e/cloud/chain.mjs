// Linux cloud container only. KPROOF chain data for the web proofs, built through the API (never SQL writes), by
// reusing the API repo's own proof fixture (scripts/kproof/proofs/lib.mjs `fixture()`): a fresh KPROOF world per run —
// main warehouse, a kitchen with its own store, vendor + donor, KitchenManager/Cook staffed there, the Storekeeper
// keeping both warehouses, an Active season, a beneficiary — plus its helpers (receipt, toKitchen, meal, plan,
// manualOrder, produce, …). Names are `KPROOF-…` + a run tag, UTF-8 from node. Passwords stay in memory.
//
// The fixture's target guard wants the operator to confirm the database: this is the container's throwaway dev database
// `ams_modular` (docs/WEB-CHAIN-CLOUD-SETUP.md), confirmed here. PGPASSWORD is the compose file's committed dev value.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { API_DIR } from './api.mjs';

process.env.AMS_KPROOF_DB ??= 'ams_modular';
process.env.AMS_KPROOF_CONFIRM ??= process.env.AMS_KPROOF_DB;
process.env.PGPASSWORD ??= 'postgres';

export const lib = await import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'lib.mjs')).href);
export const finlib = () => import(pathToFileURL(join(API_DIR, 'scripts', 'kproof', 'proofs', 'finlib.mjs')).href);

/** A fresh KPROOF fixture (see the header). Returns the API lib's fixture object: { tag, tokens, users, ids, …helpers }. */
export async function chain() {
  return lib.fixture();
}

/** A document number by id, read back through the API detail (for PROGRESS quotes). */
export async function numberOf(path, token) {
  return (await lib.api('GET', path, token)).number;
}
