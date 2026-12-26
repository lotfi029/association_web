import { describe, expect, it } from 'vitest';
import * as catalogModule from '@core/permissions/permissions';
import { legacyRuleFor } from '@core/router/legacy-map';
import { allowedCreateTypes, groupedCreateTypes, searchCreateTypes, usualCreateTypes } from './create-type-rules';
import { CREATE_GROUPS, CREATE_TYPES, type CreateType } from './create-types';
import { IA_PAGES, pageForPath } from './ia';

const all = () => true;
const holder = (...held: string[]) => (p: string) => held.includes(p);
const ids = (types: readonly CreateType[]) => types.map((t) => t.id);
const byId = (id: string) => CREATE_TYPES.find((t) => t.id === id)!;
const found = (query: string) => ids(searchCreateTypes(CREATE_TYPES, query));

describe('the types of «ماذا تريد أن تضيف؟»', () => {
  it('lists the 21 types in their four groups, in the approved order', () => {
    const names = groupedCreateTypes(CREATE_TYPES).map((g) => [g.label, g.types.map((t) => t.short)]);
    expect(names).toEqual([
      ['المخزون', ['استلام', 'صرف', 'تحويل', 'تسوية', 'إعارة', 'أمر شراء', 'رصيد أول المدة']],
      ['الحسابات', ['قبض', 'صرف', 'تحويل', 'تسوية بسيطة', 'تحصيل قسط', 'قرض جديد', 'جرد خزينة']],
      ['المطبخ', ['بند إنتاج', 'صرف وجبات', 'هدر وجبات', 'مرتجع للمخزن', 'إتلاف مواد']],
      ['الأشخاص', ['أسرة جديدة', 'موظف جديد']],
    ]);
    expect(new Set(ids(CREATE_TYPES)).size).toBe(21);
    // Standing alone, no two types read the same.
    expect(new Set(CREATE_TYPES.map((t) => t.label)).size).toBe(21);
  });

  it('gates every type by permissions of the catalog', () => {
    const flat = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(flat));
    const catalog = new Set(flat(catalogModule));
    for (const t of CREATE_TYPES) for (const p of [t.permission, t.also ?? []].flat()) expect(catalog.has(p), `${t.id}: ${p}`).toBe(true);
  });

  it('opens a real tab with `new=1`, on an address no old-URL redirect takes', () => {
    for (const t of CREATE_TYPES) {
      const page = pageForPath(t.path)!;
      expect(page.path, t.id).toBe(t.path);
      expect(page.tabs.some((x) => x.id === t.query['tab']), t.id).toBe(true);
      expect(page.tabParam, t.id).toBe('tab');
      expect(t.query['new'], t.id).toBe('1');
      expect(legacyRuleFor(t.path, t.query), t.id).toBeNull();
    }
  });

  it('agrees with the page header action of the same type (permission, page, tab, query)', () => {
    const ACTIONS: Readonly<Record<string, readonly [page: string, action: string]>> = {
      'stock-receipt': ['docs', 'pr'],
      'stock-issue': ['docs', 'si'],
      'stock-transfer': ['docs', 'st'],
      'stock-adjustment': ['docs', 'sa'],
      'opening-balance': ['docs', 'ob'],
      lending: ['lend', 'lending'],
      'loan-collection': ['floan', 'collect'],
      loan: ['floan', 'loan'],
      'meal-distribution': ['kmeals', 'distribution'],
      'meal-waste': ['kmeals', 'waste'],
    };
    for (const [id, [pageId, actionId]] of Object.entries(ACTIONS)) {
      const page = IA_PAGES.find((p) => p.id === pageId)!;
      const action = page.actions!.find((a) => a.id === actionId)!;
      const type = byId(id);
      expect([type.permission].flat(), id).toEqual([action.permission]);
      expect(type.also, id).toBeUndefined();
      expect(type.path, id).toBe(page.path);
      expect(type.query, id).toEqual({ [page.tabParam]: action.tab, new: '1', ...action.query });
    }
  });

  it('opens the windows of «الحركات», whose create buttons are in its lists, not in the page header', () => {
    const page = IA_PAGES.find((p) => p.id === 'ftx')!;
    const WINDOWS: Readonly<Record<string, readonly [permissions: readonly string[], query: Readonly<Record<string, string>>]>> = {
      income: [['Finance.Transactions.Create'], { tab: 'register', new: '1', kind: 'Income' }],
      expense: [['Finance.Transactions.Create'], { tab: 'register', new: '1', kind: 'Expense' }],
      'money-transfer': [['Finance.Transactions.Create'], { tab: 'register', new: '1', kind: 'Transfer' }],
      entry: [['Finance.Entries.Create', 'Finance.Entries.Free'], { tab: 'entries', new: '1' }],
    };
    expect(page.actions).toBeUndefined();
    for (const [id, [permissions, query]] of Object.entries(WINDOWS)) {
      const type = byId(id);
      expect([type.permission].flat(), id).toEqual(permissions);
      expect(type.also, id).toBeUndefined();
      expect(type.path, id).toBe(page.path);
      expect(type.query, id).toEqual(query);
    }
  });
});

describe('a production line', () => {
  it('has no header action: its type opens the window of the button above the list, with the permission of that button', () => {
    const { permission, also, path, query } = byId('production-line');
    expect({ permission, also, path, query }).toEqual({
      permission: 'Kitchen.Production.Create',
      also: undefined,
      path: '/kitchen/production',
      query: { tab: 'lines', new: '1' },
    });
  });
});

describe('who sees a type', () => {
  it('everything for who holds everything, nothing for who holds nothing', () => {
    expect(allowedCreateTypes(all)).toEqual(CREATE_TYPES);
    expect(allowedCreateTypes(holder())).toEqual([]);
  });

  it('needs the create permission and the page its window opens on', () => {
    expect(ids(allowedCreateTypes(holder('Finance.Loans.Manage', 'Finance.Loans.View')))).toEqual(['loan']);
    expect(allowedCreateTypes(holder('Finance.Loans.Manage'))).toEqual([]);
    expect(allowedCreateTypes(holder('Finance.Loans.View'))).toEqual([]);
  });

  it('takes any one of the permissions the button of the screen takes', () => {
    expect(ids(allowedCreateTypes(holder('Finance.Entries.Free', 'Finance.Entries.View')))).toEqual(['entry']);
    expect(ids(allowedCreateTypes(holder('Finance.Entries.Create', 'Finance.Entries.View')))).toEqual(['entry']);
    expect(allowedCreateTypes(holder('Finance.Entries.Free'))).toEqual([]);
  });

  it('needs the very tab, not only another tab of the page', () => {
    // «الحركات» opens through the simple entries; the register, where an income is made, stays closed.
    expect(ids(allowedCreateTypes(holder('Finance.Transactions.Create', 'Finance.Entries.View')))).toEqual([]);
    expect(ids(allowedCreateTypes(holder('HR.Employees.Create', 'HR.Employees.AssignPermissions')))).toEqual([]);
  });

  it('a kitchen return and a write-off need the store and their own list as well', () => {
    const write = ['Kitchen.MaterialWriteOffs.Create', 'Kitchen.Stock.View'];
    expect(ids(allowedCreateTypes(holder(...write, 'Kitchen.MaterialWriteOffs.View')))).toEqual(['material-write-off']);
    // With the returns list only, the address would open the return's window instead.
    expect(allowedCreateTypes(holder(...write, 'Kitchen.MaterialReturns.View'))).toEqual([]);
    expect(allowedCreateTypes(holder('Kitchen.MaterialWriteOffs.Create', 'Kitchen.MaterialWriteOffs.View'))).toEqual([]);
    expect(ids(allowedCreateTypes(holder('Kitchen.MaterialReturns.Confirm', 'Kitchen.MaterialReturns.View', 'Kitchen.Stock.View')))).toEqual(['material-return']);
  });

  it('leaves out a group with no type in it', () => {
    const types = allowedCreateTypes(holder('HR.Employees.Create', 'HR.Employees.View'));
    expect(groupedCreateTypes(types).map((g) => g.id)).toEqual(['people']);
    expect(CREATE_GROUPS).toHaveLength(4);
  });
});

describe('the six usual types', () => {
  it('are the first six of the owner’s list for who may create everything', () => {
    expect(usualCreateTypes(CREATE_TYPES).map((t) => t.label)).toEqual(['صرف أصناف', 'صرف', 'بند إنتاج', 'استلام أصناف', 'قبض', 'صرف وجبات']);
  });

  it('are fewer for who may create fewer, never filled with other types', () => {
    const keeper = allowedCreateTypes(holder('Inventory.StockEntries.Create', 'Inventory.StockEntries.View'));
    expect(keeper).toHaveLength(3);
    expect(ids(usualCreateTypes(keeper))).toEqual(['stock-issue', 'stock-receipt']);
    expect(usualCreateTypes([byId('employee')])).toEqual([]);
    expect(usualCreateTypes([])).toEqual([]);
  });
});

describe('the search', () => {
  it('finds by the short name, the full name, the description and the group', () => {
    expect(found('هدر')).toEqual(['meal-waste']);
    expect(found('صرف أصناف')).toEqual(['stock-issue']);
    expect(found('تبرع عيني')).toEqual(['stock-receipt']);
    expect(found('الأشخاص')).toEqual(['family', 'employee']);
    expect(found('المطبخ')).toHaveLength(5);
  });

  it('reads the forms of alef, ة/ه and ى/ي as one letter', () => {
    expect(found('ايراد')).toEqual(found('إيراد'));
    expect(found('إيراد')).toContain('income');
    expect(found('اسره')).toContain('family');
    expect(found('خزينه')).toEqual(['cash-count']);
    expect(found('عينى')).toEqual(['stock-receipt']);
  });

  it('finds the finance documents by their names and by the older words', () => {
    expect(found('قبض')).toEqual(['income']);
    expect(found('إيراد')).toEqual(['income']);
    expect(found('صرف')).toContain('expense');
    expect(found('مصروف')).toEqual(['expense']);
    expect(found('تسوية بسيطة')).toEqual(['entry']);
  });

  it('finds nothing for a name no document has, and everything for spaces', () => {
    expect(found('قطار')).toEqual([]);
    expect(found('  ')).toHaveLength(21);
  });

  it('looks only among the types it is given', () => {
    expect(searchCreateTypes([byId('income')], 'هدر')).toEqual([]);
  });
});
