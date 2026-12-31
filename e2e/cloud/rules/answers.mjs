// Made-up answers in the right shape (`shapes.mjs`), in three amounts: `nothing`, `normal` (a normal day) and `much` (long
// names, large numbers, hundreds of rows, every section full). The same address always gets the same answer.
import { createHash } from 'node:crypto';

/** The day the made-up records live in; the browser's clock stands on it too (`browser.mjs`). */
export const NOW = '2026-06-15T09:30:00Z';

// A list that is read page by page has hundreds of rows. One that is read whole (a setup list) has tens, and so has a list
// of one record: 200 suppliers with 200 items each is no busy day, it is 40,000 rows.
const PAGED = { nothing: 0, normal: 12, much: 200 };
const WHOLE = { nothing: 0, normal: 8, much: 40 };
const OF_ONE = { nothing: 0, normal: 4, much: 25 };
const PARTS = { nothing: 0, normal: 3, much: 8 };
const TOTAL = { nothing: 0, normal: 12, much: 640 };
const DEEPEST = 7;

const PEOPLE = ['محمود عبد الله', 'فاطمة السيد حسن', 'أحمد إبراهيم', 'منى خالد', 'سعيد عبد الرحمن', 'هدى مصطفى'];
const THINGS = ['أرز مصري', 'زيت عباد الشمس', 'بطانية شتوية', 'كرسي متحرك', 'عدس أصفر', 'حقيبة مدرسية'];
const LONG_PERSON = 'عبد الرحمن محمد عبد العزيز إبراهيم السيد الشرقاوي أبو المجد';
const LONG_THING = 'كرتونة مواد غذائية متكاملة للأسر الأولى بالرعاية تشمل الأرز والسكر والزيت والمكرونة والبقوليات';
const NOTE = 'تمت المراجعة مع مسؤول المخزن.';
const LONG_NOTE = 'تمت المراجعة مع مسؤول المخزن ومندوب الجمعية، ويُستكمل الباقي في موعد الصرف التالي بعد التأكد من بيانات كل أسرة وعدد أفرادها.';

/** The words a field typed only as `string` can hold; an unknown one is shown as «—». */
const STATES = ['Draft', 'Submitted', 'Active', 'Approved', 'Completed', 'Cancelled'];

/** What a line of the stock's movements comes from: a receipt and an issue open their document, a count has none. */
const VOUCHERS = ['PurchaseReceipt', 'StockIssue', 'StockCount'];

/** The modules of the notifications, and the one kind whose button every reader of the made-up answers may press. */
const NOTIFICATION_MODULES = ['inventory', 'kitchen', 'finance', 'families', 'sponsorships', 'employees', 'me'];
const LOW_STOCK = 11;

/** Two names of one kind of record, so that a row's `familyId` is found in the families' list. */
const SAME = { beneficiary: 'family', product: 'item', uom: 'unit', donor: 'supplier', sponsor: 'supplier', vendor: 'supplier', manager: 'employee' };
const NOT_A_RECORD = new Set(['api', 'lookup', 'lookups', 'mine', 'inventory', 'finance', 'kitchen', 'spn', 'reports']);

const one = (word) => word.replace(/ies$/, 'y').replace(/(ss|x|ch|sh)es$/, '$1').replace(/([^s])s$/, '$1');
const kindOf = (word) => {
  const last = one(word).split('-').at(-1).toLowerCase();
  return SAME[last] ?? last;
};
const heads = new Map();
export const guid = (kind, i) => {
  if (!heads.has(kind)) heads.set(kind, createHash('md5').update(kind).digest('hex').slice(0, 8));
  return `${heads.get(kind)}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
};
const GUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const day = (i) => new Date(Date.parse(NOW) - ((i % 40) - 8) * 86_400_000).toISOString();

/** Reads that rightly answer nothing: an address made from another record's address, which no type names. */
const NOTHING = /\/fund-check$/;

/** `answer(method, url)` -> `{ body, total, known }`. `known` is false when no read in the app says what the address gives. */
export function answerer({ reads, defs, dates }, amount) {
  const isDate = new Set(dates);
  const byPattern = new Map();
  for (const r of reads) byPattern.set(`${r.method}${r.pattern}`, [...(byPattern.get(`${r.method}${r.pattern}`) ?? []), r.shape]);
  const patterns = [...byPattern].map(([pattern, shapes]) => ({ parts: pattern.split('/'), shape: shapes.reduce(join) }));

  /** Two reads of one address see different fields of one answer. */
  function join(a, b) {
    if (a.k === 'any' || a.k === 'null') return b;
    if (a.k !== b.k) return a;
    if (a.k === 'list') return { ...a, of: join(a.of, b.of) };
    if (a.k !== 'ref' || a.id === b.id) return a;
    const id = `${a.id}+${b.id}`;
    defs[id] ??= { ...defs[a.id], props: { ...defs[b.id].props, ...defs[a.id].props } };
    return { ...a, id };
  }

  const find = (address) => {
    const asked = address.split('/');
    const fits = patterns.filter((p) => p.parts.length === asked.length && p.parts.every((s, i) => s === '*' || s === asked[i]));
    return fits.sort((a, b) => a.parts.filter((s) => s === '*').length - b.parts.filter((s) => s === '*').length)[0]?.shape ?? null;
  };

  const text = (name, i, owner) => {
    const at = (list) => list[i % list.length];
    if (/(At|Utc|Instant|Time)$/.test(name)) return day(i);
    if (/([a-z]Date|From|To|Until|Day|Month|On|Since)$|^(date|from|to|on|day|month|asOf|until|start|end)$/.test(name)) return day(i).slice(0, 10);
    if (/phone|mobile/i.test(name)) return '01012345678';
    if (/nationalId/i.test(name)) return '29001011234567';
    if (/email/i.test(name)) return 'name@example.org';
    if (/(url|href|path)$/i.test(name)) return '';
    if (/(code|numbers?|no|sku|reference|serial|barcode)$/i.test(name)) return `REC-${String(i + 1).padStart(amount === 'much' ? 9 : 4, '0')}`;
    if (name === 'voucherType') return at(VOUCHERS);
    if (/^modules?$/.test(name) && owner.startsWith('Notification')) return at(NOTIFICATION_MODULES);
    if (/(status|state|kind|type|mode|source|direction|method|role|module|entity|category)$/i.test(name)) return at(STATES);
    if (/key$/i.test(name)) return `key-${i + 1}`;
    if (isDate.has(name)) return day(i).slice(0, 10);
    if (/(note|reason|description|message|detail|address|summary|hint|sentence|text)s?(Ar)?$/i.test(name)) return amount === 'much' ? LONG_NOTE : NOTE;
    const person = /full|employee|family|beneficiary|member|manager|person|user|borrower|keeper|officer|By(NameAr|Name)?$/i.test(name) || /Employee|Member|Beneficiary|Family|Borrower|Person/.test(owner);
    if (amount === 'much') return `${person ? LONG_PERSON : LONG_THING} ${i + 1}`;
    return at(person ? PEOPLE : THINGS);
  };

  const number = (name, i, owner) => {
    // A person's own kinds, and the days for everyone: each row is a kind of its own.
    if (name === 'kind' && (owner === 'MyNotificationKind' || owner === 'NotificationKindDays')) return i + 1;
    if (name === 'kind' && owner.startsWith('Notification')) return LOW_STOCK;
    if (/year/i.test(name)) return 2026;
    if (/^month$|MonthNumber$/i.test(name)) return 6;
    if (/percent|rate|ratio|share|pct/i.test(name)) return amount === 'nothing' ? 0 : 60;
    if (amount === 'nothing') return 0;
    if (/amount|value|cost|price|balance|money|paid|remaining|due$|debt|required|collected|income|expense|limit|payout|credit|debit|opening|closing|net/i.test(name) && !/count|days/i.test(name)) {
      return amount === 'much' ? 9_876_543.21 + i : 120 + i * 35;
    }
    return amount === 'much' ? 1234 + i : 3 + (i % 5);
  };

  /** `kind`: the record an `id` belongs to; `main`: the answer's own rows; `within`: the types already open, so that nesting ends. */
  const make = (s, name, i, { owner = '', kind, main = false, within = [], rows }) => {
    // The bell is there whatever the person has: with nothing at all its list is seen empty.
    if (name === 'notificationsBell') return true;
    if (s.empty && (amount === 'nothing' || within.length >= DEEPEST)) return null;
    const next = { owner, kind, within, rows };
    switch (s.k) {
      case 'one': return s.of[i % s.of.length];
      case 'boolean': return /active|enabled|allow|can|inScope|valid/i.test(name) ? true : i % 3 === 1;
      case 'number': return number(name, i, owner);
      case 'string': {
        if (/nationalId$/i.test(name)) return text(name, i, owner);
        if (/^parent.*Id$/.test(name)) return i % 3 === 0 && s.empty ? null : guid(kind, i - (i % 3));
        if (/^ids?$/.test(name)) return guid(kind, i);
        if (/Ids?$/.test(name)) return guid(kindOf(name.replace(/Ids?$/, '').replace(/.*[a-z](?=[A-Z])/, '')), i % 5);
        return text(name, i, owner);
      }
      case 'list': {
        const again = s.of.k === 'ref' ? within.filter((d) => d === s.of.id).length : 0;
        const n = within.length >= DEEPEST || again > 1 ? 0 : main ? rows : again ? Math.min(2, PARTS[amount]) : PARTS[amount];
        return Array.from({ length: n }, (_, j) => make(s.of, name, main ? j : i + j, next));
      }
      case 'tuple': return s.of.map((t, j) => make(t, name, j, next));
      case 'ref': {
        const def = defs[s.id];
        if (within.filter((d) => d === s.id).length > 1) return s.empty ? null : {};
        const inside = { owner: def.name, kind, within: [...within, s.id], rows };
        const out = {};
        for (const [p, t] of Object.entries(def.props)) out[p] = make(t, p, i, { ...inside, main: main === 'page' && t.k === 'list' });
        if (def.map && amount !== 'nothing') STATES.forEach((k, j) => (out[k] = make(def.map, k, j, inside)));
        return out;
      }
      default: return null;
    }
  };

  return (method, url) => {
    const shape = find(`${method}${url.pathname}`);
    if (!shape) return { body: null, total: 0, known: NOTHING.test(url.pathname) };
    const segments = url.pathname.split('/').filter(Boolean);
    const kind = kindOf(segments.filter((x) => !GUID.test(x) && !NOT_A_RECORD.has(x)).at(-1) ?? 'record');
    const ids = url.searchParams.getAll('ids').flatMap((v) => v.split(','));
    const size = Number(url.searchParams.get('pageSize') ?? url.searchParams.get('size') ?? url.searchParams.get('take')) || null;
    const rows = ids.length || (size ? Math.min(size, PAGED[amount]) : (segments.some((x) => GUID.test(x)) ? OF_ONE : WHOLE)[amount]);
    const body = make({ ...shape, empty: false }, '', 0, { kind, main: shape.k === 'list' ? true : 'page', rows });
    if (Array.isArray(body)) ids.forEach((v, i) => body[i] && 'id' in body[i] && (body[i].id = v));
    else if (body && typeof body === 'object') {
      if ('id' in body && GUID.test(segments.at(-1))) body.id = segments.at(-1);
      if ('totalCount' in body) body.totalCount = TOTAL[amount];
    }
    return { body, total: ids.length || (size ? TOTAL[amount] : rows), known: true };
  };
}
