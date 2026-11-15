// INV3-W0 (WC11): the web V3 proof fixture, idempotent — every W-phase e2e runs it first. Creates only, never deletes or
// edits (BR-007). Every Arabic string comes from inv3-seed.json, read as UTF-8 from that file. Every name and code starts
// with KPROOF-INV3; a row that already exists is reused.
//
// Masters only, no stock movements (a proof seeds its own documents):
// - the rice template (size × brand) and its 4 variants;
// - oil with a carton of 12 bottles;
// - sugar with a sack of 50 kg;
// - the wheelchair, a lending item;
// - 3 warehouses: main (the Storekeeper keeps it), branch, and receiving (RequireReceiving);
// - a donor and a vendor;
// - 2 families.
//
//   node e2e/cloud/inv3-seed.mjs      prints the ids as JSON on stdout (the last line)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { must } from './api.mjs';
import { familyHead, createFamily } from './famlib.mjs';
import { log } from './login.mjs';
import { employeeIdOf } from './crlib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const F = JSON.parse(readFileSync(join(HERE, 'inv3-seed.json'), 'utf8'));
const A = 'Admin';
const list = (d) => (Array.isArray(d) ? d : (d?.items ?? []));
const out = { groups: {}, uoms: {}, attributes: {}, values: {}, items: {}, variants: [], warehouses: {}, suppliers: {}, families: [] };

// ─── item groups ────────────────────────────────────────────────────────────────────────────────────────────────────
const groups = list(await must(A, 'GET', '/api/inventory/item-groups?includeInactive=true'));
for (const [key, nameAr] of Object.entries(F.groups)) {
  out.groups[key] = groups.find((g) => g.nameAr === nameAr)?.id ?? (await must(A, 'POST', '/api/inventory/item-groups', { nameAr, parentId: null })).id;
}

// ─── units ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const uoms = list(await must(A, 'GET', '/api/inventory/uoms?includeInactive=true'));
for (const [key, u] of Object.entries(F.uoms)) {
  out.uoms[key] = uoms.find((x) => x.nameAr === u.nameAr)?.id ?? (await must(A, 'POST', '/api/inventory/uoms', u)).id;
}

// ─── attributes and values ──────────────────────────────────────────────────────────────────────────────────────────
let attributes = list(await must(A, 'GET', '/api/inventory/item-attributes'));
for (const [key, a] of Object.entries(F.attributes)) {
  let attr = attributes.find((x) => x.nameAr === a.nameAr);
  if (!attr) {
    await must(A, 'POST', '/api/inventory/item-attributes', { nameAr: a.nameAr });
    attributes = list(await must(A, 'GET', '/api/inventory/item-attributes'));
    attr = attributes.find((x) => x.nameAr === a.nameAr);
  }
  out.attributes[key] = attr.id;
  out.values[key] = [];
  for (const [i, [value, code]] of a.values.entries()) {
    if (!attr.values.some((v) => v.code === code)) {
      await must(A, 'POST', `/api/inventory/item-attributes/${attr.id}/values`, { value, code, sortOrder: i + 1 });
    }
  }
  attr = list(await must(A, 'GET', '/api/inventory/item-attributes')).find((x) => x.id === attr.id);
  out.values[key] = a.values.map(([, code]) => attr.values.find((v) => v.code === code).id);
}

// ─── items ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const findItem = async (code) =>
  list(await must(A, 'GET', `/api/inventory/items?includeInactive=true&search=${encodeURIComponent(code)}`)).find((i) => i.code === code);
for (const [key, it] of Object.entries(F.items)) {
  let item = await findItem(it.code);
  if (!item) {
    await must(A, 'POST', '/api/inventory/items', {
      code: it.code,
      nameAr: it.nameAr,
      itemGroupId: out.groups[it.group],
      stockUomId: out.uoms[it.uom],
      isTemplate: !!it.template,
      attributeIds: it.template ? it.template.map((a) => out.attributes[a]) : null,
      description: F.tag,
    });
    item = await findItem(it.code);
  }
  out.items[key] = item.id;
  for (const [uom, factor] of it.itemUoms ?? []) {
    const have = await must(A, 'GET', `/api/inventory/items/${item.id}/uoms`);
    if (!have.some((u) => u.uomId === out.uoms[uom] && u.source === 'Item')) {
      await must(A, 'POST', `/api/inventory/items/${item.id}/uoms`, { uomId: out.uoms[uom], factor });
    }
  }
  if (it.lendable && !item.isLendable) {
    await must(A, 'PUT', `/api/inventory/items/${item.id}/lendable`, { isLendable: true, defaultLoanDays: it.lendable });
  }
  if (it.template) {
    // Every size × brand combination; the preview marks the existing ones, so a re-run creates nothing.
    const valueIds = it.template.flatMap((a) => out.values[a]);
    const preview = await must(A, 'POST', `/api/inventory/items/${item.id}/variants/preview`, { valueIds });
    const combos = preview.filter((r) => !r.exists).map((r) => r.valueIds);
    if (combos.length) await must(A, 'POST', `/api/inventory/items/${item.id}/variants`, { combos });
    out.variants = list(await must(A, 'GET', `/api/inventory/items?includeInactive=true&templateId=${item.id}`)).map((v) => ({ id: v.id, code: v.code }));
  }
}

// ─── warehouses ─────────────────────────────────────────────────────────────────────────────────────────────────────
const warehouses = list(await must(A, 'GET', '/api/inventory/warehouses?includeInactive=true&kind=All'));
for (const [key, w] of Object.entries(F.warehouses)) {
  // J (D-6): a warehouse code is server-generated now (the code sent below is ignored) - find the seed's own by name;
  // a pre-J database keeps its typed code, so the code still matches there.
  let wh = warehouses.find((x) => x.code === w.code) ?? warehouses.find((x) => x.nameAr === w.nameAr);
  const id = wh?.id ?? (await must(A, 'POST', '/api/inventory/warehouses', { code: w.code, nameAr: w.nameAr, warehouseType: w.type, address: null, notes: F.tag })).id;
  out.warehouses[key] = id;
  if (w.requireReceiving && !wh?.requireReceiving) {
    await must(A, 'PUT', `/api/inventory/warehouses/${id}/require-receiving`, { requireReceiving: true });
  }
  if (w.keeper) {
    const employeeId = employeeIdOf(w.keeper);
    const keepers = await must(A, 'GET', `/api/inventory/warehouses/${id}/keepers`);
    if (employeeId && !keepers.some((k) => k.employeeId === employeeId)) {
      await must(A, 'POST', `/api/inventory/warehouses/${id}/keepers`, { employeeId });
    }
  }
}

// ─── suppliers ──────────────────────────────────────────────────────────────────────────────────────────────────────
const suppliers = list(await must(A, 'GET', '/api/suppliers?includeInactive=true'));
for (const [key, s] of Object.entries(F.suppliers)) {
  out.suppliers[key] =
    suppliers.find((x) => x.nameAr === s.nameAr)?.id ??
    (await must(A, 'POST', '/api/suppliers', { ...s, phone: null, email: null, address: null, contactPerson: null, taxNumber: null, notes: F.tag })).id;
}

// ─── families (the legacy alias: no governorate needed, the shape the API's own fixture uses) ───────────────────────
const lookup = async (path, nameAr) => {
  const rows = list(await must(A, 'GET', `${path}?includeInactive=true`));
  return rows.find((r) => r.isActive)?.id ?? (await must(A, 'POST', path, { nameAr })).id;
};
const socialStatusId = await lookup('/api/social-statuses', `${F.tag} حالة`);
const caseTypeId = await lookup('/api/case-types', `${F.tag} نوع`);
for (const name of F.families) {
  const found = list(await must(A, 'GET', `/api/families?includeInactive=true&searchText=${encodeURIComponent(name)}`)).find((f) => f.fullNameAr === name || f.nameAr === name);
  out.families.push(found?.id ?? (await createFamily((m, p, b) => must(A, m, p, b), { fullNameAr: name, socialStatusId, caseTypeIds: [caseTypeId], notes: F.tag, head: familyHead(name) })).id);
}

log(`inv3-seed: ${Object.keys(out.items).length} items + ${out.variants.length} variants, ${Object.keys(out.warehouses).length} warehouses, ${out.families.length} families`);
console.log(JSON.stringify(out));
