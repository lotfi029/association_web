// RETIRED (KW2, Kitchen V2): this proof drove the pre-KV2 kitchen screens (production orders / plans, deliveries, kitchen
// stock, the KX extras flow), whose API routes now answer 410. Replaced by e2e/cloud/kmenu.mjs (every kitchen page per role)
// and the workflow by kline.mjs, kmd.mjs, krc.mjs and kwin.mjs. Kept as history; it exits without running.
console.log('kxw0.mjs is retired (Kitchen V2) - run kmenu.mjs, kwin.mjs and the proof of the page instead.');
process.exit(0);
// KXW-0 route proof (FR-017, W12/K6/R4): every extras route answers at the API under test; the catalog; the list's paging base.
// Re-run after the API moves (`node e2e/cloud/kxw0.mjs`, AMS_API_DIR = the API checkout, the cloud env loaded).
const { API_URL, loginAdmin } = await import(`${process.env.AMS_API_DIR ?? '/home/user/association_api'}/scripts/lib/ams-client.mjs`);
const token = await loginAdmin();
const H = { Accept: 'application/json', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' };
const call = async (method, path, body) => {
  const r = await fetch(API_URL + path, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let data = null; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, title: data?.title ?? null, data, total: r.headers.get('x-total-count') };
};
const z = '00000000-0000-0000-0000-000000000001';
const all = await call('GET', '/api/kitchen/extras?status=all');
const real = Array.isArray(all.data) ? all.data[0] : null;
const order = real?.productionOrderId ?? z;
const rows = [
  ['POST /api/kitchen/extras/preview', await call('POST', '/api/kitchen/extras/preview', { productionOrderId: z, productId: z, quantity: 1, charge: null })],
  ['POST /api/kitchen/extras', await call('POST', '/api/kitchen/extras', {})],
  ['GET /api/kitchen/extras', all],
  ['GET /api/kitchen/extras/{id}', await call('GET', `/api/kitchen/extras/${real?.id ?? z}`)],
  ['GET /api/kitchen/extras/badge', await call('GET', '/api/kitchen/extras/badge')],
  ['PUT /api/kitchen/extras/{id}/approve', await call('PUT', `/api/kitchen/extras/${z}/approve`, {})],
  ['PUT /api/kitchen/extras/{id}/reject', await call('PUT', `/api/kitchen/extras/${z}/reject`, { note: 'KPROOF فحص المسار' })],
  ['PUT /api/kitchen/extras/{id}/cancel', await call('PUT', `/api/kitchen/extras/${z}/cancel`, { reason: 'KPROOF فحص المسار' })],
  ['PUT /api/kitchen/extras/{id}/reduce', await call('PUT', `/api/kitchen/extras/${z}/reduce`, { quantity: 1, note: 'KPROOF فحص المسار' })],
  ['GET /api/kitchen/lookups/production-meals', await call('GET', `/api/kitchen/lookups/production-meals?productionOrderId=${order}`)],
  ['GET /api/kitchen-reports/extras', await call('GET', '/api/kitchen-reports/extras?page=0&pageSize=5')],
];
for (const [route, r] of rows) {
  const shape = Array.isArray(r.data) ? `array(${r.data.length})` : r.title ?? (typeof r.data === 'object' && r.data ? `{${Object.keys(r.data).slice(0, 6).join(',')}}` : '');
  console.log(`${route.padEnd(44)} → ${r.status} ${shape}`);
}
const catalog = await call('GET', '/api/permissions/catalog');
console.log(`GET /api/permissions/catalog → ${catalog.status}, ${catalog.data.length} permissions; Kitchen.Extras.*: ${catalog.data.filter((p) => p.permission.startsWith('Kitchen.Extras.')).map((p) => p.permission).join(', ')}`);
const p0 = await call('GET', '/api/kitchen/extras?status=all&page=0&pageSize=2');
const p1 = await call('GET', '/api/kitchen/extras?status=all&page=1&pageSize=2');
const big = await call('GET', '/api/kitchen/extras?status=all&page=0&pageSize=501');
const open = await call('GET', '/api/kitchen/extras');
const sorted = all.data.map((e) => e.number);
console.log(`paging: whole list (status=all) ${all.data.length} rows, X-Total-Count ${all.total}`);
console.log(`paging: page=0&pageSize=2 → ${p0.data.map((e) => e.number).join(',')} (X-Total-Count ${p0.total}); page=1 → ${p1.data.map((e) => e.number).join(',')}`);
console.log(`paging: page 0 = rows 1-2 of the whole list: ${JSON.stringify(p0.data.map((e) => e.number)) === JSON.stringify(sorted.slice(0, 2))}; page 1 = rows 3-4: ${JSON.stringify(p1.data.map((e) => e.number)) === JSON.stringify(sorted.slice(2, 4))}`);
console.log(`paging: pageSize=501 → ${big.status} ${JSON.stringify(big.data?.errors ?? big.title)}`);
console.log(`default status (no status): ${open.data.length} rows, statuses ${[...new Set(open.data.map((e) => e.status))].join(',')}`);
