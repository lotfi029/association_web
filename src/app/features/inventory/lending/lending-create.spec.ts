import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { BeneficiariesPermissions, InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { dateInputText, plainText } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { day, detail, LENDINGS, loan, Manage, openScreen, Refusal, Rows, View, type Answer } from './lending.fixture';
import { LendingLendingsTab } from './lendings-tab';

const FAMILY = { id: 'f1', familyNumber: 'BEN_001', nameAr: 'أسرة خالد', status: 'Active', statusAr: 'نشطة', phone: '01000000001', head: { id: 'm1', fullNameAr: 'خالد أحمد' } };
const MEMBERS = [
  { id: 'm1', fullNameAr: 'خالد أحمد', relationAr: 'رب الأسرة', status: 'Active' },
  { id: 'm2', fullNameAr: 'منى خالد', relationAr: 'ابنة', status: 'Active' },
];
const unit = (n: number, over: object = {}) => ({
  id: `u${n}`, unitNumber: `AST_00000${n}`, productId: 'p1', productNameAr: 'كرسي متحرك', serialNumber: null, status: 'Available', condition: 'Good', conditionAr: 'جيد', ...over,
});
const RECORD = { openUnits: 0, overdueUnits: 0, returnedOnTime: 4, returnedLate: 0, lost: 0, returnedDamaged: 0 };
const NEW = { id: loan(9).id, number: 'LND_000009', warnings: [] };

/** What the server says; `over` answers first. */
const server = (over: Answer = () => undefined): Answer => (req) => {
  const said = over(req);
  if (said !== undefined) return said;
  const at = `${req.method} ${req.url}`;
  const all: Readonly<Record<string, unknown>> = {
    'GET /api/families': [FAMILY],
    'GET /api/families/f1/beneficiaries': MEMBERS,
    'GET /api/families/f1/lendings/summary': RECORD,
    'GET /api/inventory/lendable-units': req.params.get('warehouseId') === 'w1' ? [unit(1), unit(2)] : [],
    'GET /api/inventory/items': [
      { id: 'p0', code: 'ITM-0', nameAr: 'أرز', stockUomId: 'x', isActive: true, kind: 'Item', isLendable: false },
      { id: 'p1', code: 'ITM-1', nameAr: 'كرسي متحرك', stockUomId: 'x', isActive: true, kind: 'Item', isLendable: true },
    ],
    'GET /api/inventory/uoms': [],
    [`POST ${LENDINGS}/opening`]: NEW,
    [`GET ${LENDINGS}`]: [],
    [`GET ${LENDINGS}/period-default`]: { days: 90, dueSoonDays: 7, pledgeRequired: false },
    [`GET ${LENDINGS}/${NEW.id}`]: detail(loan(9)),
    [`POST ${LENDINGS}`]: NEW,
    [`POST ${LENDINGS}/${NEW.id}/attachments`]: { id: 'a1' },
    [`PUT ${LENDINGS}/${NEW.id}/handover`]: null,
  };
  return all[at];
};

const HELD = [View, Manage, BeneficiariesPermissions.Beneficiaries.View, InventoryPermissions.Products.View];

/** «إعارة جديدة», opened as the menu opens it. */
const opened = async (answer: Answer = server(), query = '', held: readonly string[] = HELD) => {
  const screen = await openScreen(LendingLendingsTab, { held, query: `?tab=lendings&new=1${query}`, answer });
  const { dialog, field, fill, settle, words, calls } = screen;
  /** Types in a picker and takes the first answer. */
  const choose = async (label: string, text: string): Promise<void> => {
    const box = field(label) as HTMLInputElement;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    dialog()!.querySelector('[role="option"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await settle();
  };
  const tick = async (name: string): Promise<void> => {
    [...dialog()!.querySelectorAll('label')].find((l) => words(l).includes(name))!.querySelector('input')!.click();
    await settle();
  };
  return {
    ...screen, choose, tick,
    /** What every loan needs. */
    ready: async (): Promise<void> => {
      await choose('الأسرة', 'خالد');
      await tick('AST_000001');
      await fill('سبب الإعارة', 'بعد كسر');
    },
    writes: (): HttpRequest<unknown>[] => calls.filter((c) => c.method !== 'GET'),
  };
};

/** One window for a new loan; only the wire is faked. */
describe('«إعارة جديدة»', () => {
  it('takes the family, its member, the receiver, the warehouse, the devices and the period, and hands over in one press', async () => {
    const { choose, tick, fill, field, press, dialog, writes } = await opened();
    await choose('الأسرة', 'خالد');
    await fill('الفرد', 'm2');
    expect(field('اسم المستلم').value).toBe('خالد أحمد');
    expect(field('هاتف المستلم').value).toBe('01000000001');
    await fill('اسم المستلم', 'عم خالد');
    await tick('AST_000002');
    expect(field('موعد الإرجاع').value).toBe(dateInputText(day(90)));
    await fill('سبب الإعارة', 'بعد كسر');
    await press('تسليم', dialog());
    expect(writes().map((r) => `${r.method} ${r.url}`)).toEqual([`POST ${LENDINGS}`, `PUT ${LENDINGS}/${NEW.id}/handover`]);
    expect(writes()[0].body).toEqual({
      familyId: 'f1', beneficiaryId: 'm2', warehouseId: 'w1', purpose: 'بعد كسر', periodType: 'Fixed', lentOn: day(0), expectedReturnDate: day(90),
      receiverName: 'عم خالد', receiverNationalId: null, receiverPhone: '01000000001', isHistorical: false, notes: null, unitIds: ['u2'],
    });
    // The loan is on screen, with its papers to print.
    expect(TestBed.inject(Router).url).toBe(`/inventory/lending?tab=lendings&open=${NEW.id}`);
  });

  const asking: Answer = (req) => (req.url.endsWith('/period-default') ? { days: 90, dueSoonDays: 7, pledgeRequired: true } : undefined);

  it('handing over is refused without the signed pledge when the setting requires it, and goes on once it is attached', async () => {
    const { ready, attach, press, dialog, words, writes } = await opened(server(asking));
    await ready();
    await press('تسليم', dialog());
    expect(words(dialog())).toContain('ارفع الإقرار الموقّع قبل التسليم، أو احفظ مسودة لطباعته وتوقيعه.');
    expect(writes()).toEqual([]);
    await attach('pledge.pdf');
    await press('تسليم', dialog());
    expect(writes().map((r) => r.url.split('/').at(-1))).toEqual(['lendings', 'attachments', 'handover']);
  });

  it('a draft needs no pledge: it is kept, not handed over', async () => {
    const { ready, press, dialog, writes } = await opened(server(asking));
    await ready();
    await press('حفظ كمسودة', dialog());
    expect(writes().map((r) => r.url)).toEqual([LENDINGS]);
    expect(plainText(TestBed.inject(ToastBus).messages()[0].text)).toBe('حُفظت مسودة الإعارة LND_000009');
  });

  it('says what is missing beside its field, and sends nothing', async () => {
    const { fill, press, dialog, words, writes } = await opened();
    await fill('موعد الإرجاع', '');
    await press('تسليم', dialog());
    for (const text of ['اختر الأسرة.', 'اختر جهازًا واحدًا على الأقل.', 'اكتب موعد الإرجاع، اليوم أو بعده.', 'اكتب سبب الإعارة.', 'اكتب اسم المستلم.']) expect(words(dialog())).toContain(text);
    expect(writes()).toEqual([]);
  });

  describe('«قرض قائم»', () => {
    const old = async (answer?: Answer, held?: readonly string[]) => {
      const screen = await opened(answer, '', held);
      await screen.press('قرض قائم', screen.dialog());
      return screen;
    };

    it('is a choice in the same window: the item and how many, since when, and one call that moves no stock', async () => {
      const { choose, fill, press, dialog, words, writes } = await old();
      expect(words(dialog())).toContain('لا يتحرك الرصيد');
      expect(words(dialog())).not.toContain('الأجهزة المتاحة');
      await choose('الأسرة', 'خالد');
      await choose('الصنف', 'كرسي');
      await fill('عدد الأجهزة', '2');
      await fill('تاريخ الإعارة', dateInputText(day(-60)));
      await fill('سبب الإعارة', 'من قبل النظام');
      await press('تسجيل القرض', dialog());
      expect(writes().map((r) => [r.url, r.body])).toEqual([
        [`${LENDINGS}/opening`, {
          familyId: 'f1', beneficiaryId: null, warehouseId: 'w1', productId: 'p1', supplierId: null, count: 2, serialNumbers: null, condition: 'Good', unitValue: null, purpose: 'من قبل النظام',
          periodType: 'Open', lentOn: day(-60), expectedReturnDate: null, receiverName: 'خالد أحمد', receiverNationalId: null, receiverPhone: '01000000001', notes: null,
        }],
      ]);
      expect(TestBed.inject(Router).url).toContain(`open=${NEW.id}`);
    });

    it('a pledge that could not be sent is tried again alone: the loan is never written twice', async () => {
      let up = false;
      const flaky: Answer = (req) => (req.url.endsWith('/attachments') && !up ? new Refusal(500, 'تعذّر حفظ الملف.') : undefined);
      const { choose, fill, attach, press, dialog, words, writes } = await old(server(flaky));
      await choose('الأسرة', 'خالد');
      await choose('الصنف', 'كرسي');
      await fill('سبب الإعارة', 'من قبل النظام');
      await attach('pledge.pdf');
      await press('تسجيل القرض', dialog());
      expect(words(dialog())).toContain('سُجِّل القرض LND_000009، ولم يُرفع الإقرار. تعذّر حفظ الملف.');
      up = true;
      await press('رفع الإقرار', dialog());
      expect(writes().map((r) => r.url.split('/').at(-1))).toEqual(['opening', 'attachments', 'attachments']);
      expect(TestBed.inject(Router).url).toContain(`open=${NEW.id}`);
    });

    it('and can be left without it: the loan opens', async () => {
      const { choose, fill, attach, press, dialog } = await old(server((req) => (req.url.endsWith('/attachments') ? new Refusal(500, 'x') : undefined)));
      await choose('الأسرة', 'خالد');
      await choose('الصنف', 'كرسي');
      await fill('سبب الإعارة', 'من قبل النظام');
      await attach('pledge.pdf');
      await press('تسجيل القرض', dialog());
      await press('إلغاء', dialog());
      expect(TestBed.inject(Router).url).toContain(`open=${NEW.id}`);
    });

    it('keeps who gave the devices and their serial numbers under «المزيد من التفاصيل», one number for each device', async () => {
      const donors: Answer = (req) => (req.url === '/api/suppliers/lookup' ? [{ id: 's1', nameAr: 'مؤسسة الخير', supplierType: 'DonorOrganization', isActive: true }] : undefined);
      const { choose, fill, press, dialog, words, writes } = await old(server(donors), [...HELD, SuppliersPermissions.Suppliers.View]);
      await choose('الأسرة', 'خالد');
      await choose('الصنف', 'كرسي');
      await fill('سبب الإعارة', 'من قبل النظام');
      await fill('عدد الأجهزة', '2');
      await press('المزيد من التفاصيل', dialog());
      await choose('المتبرع', 'الخير');
      await fill('الأرقام التسلسلية', 'SN-1');
      await press('تسجيل القرض', dialog());
      expect(words(dialog())).toContain('اكتب رقمًا لكل جهاز، أو اترك الأرقام فارغة.');
      expect(writes()).toEqual([]);
      await fill('الأرقام التسلسلية', 'SN-1\nSN-2');
      await press('تسجيل القرض', dialog());
      expect(writes().map((r) => r.body)).toMatchObject([{ supplierId: 's1', serialNumbers: ['SN-1', 'SN-2'] }]);
    });
  });

  describe('the devices', () => {
    const units = (calls: readonly HttpRequest<unknown>[]) => calls.filter((c) => c.url === '/api/inventory/lendable-units');

    it('are found by their number, their serial or their item; what was ticked before a search stays ticked, by its name', async () => {
      const found: Answer = (req) => (req.url === '/api/inventory/lendable-units' && req.params.get('search') === 'SN-7' ? [unit(7, { serialNumber: 'SN-7' })] : undefined);
      const { choose, tick, fill, press, settle, dialog, words, calls, writes } = await opened(server(found));
      await choose('الأسرة', 'خالد');
      await tick('AST_000001');
      await fill('ابحث في الأجهزة', 'SN-7');
      await new Promise((r) => setTimeout(r, 350));
      await settle();
      expect(units(calls).at(-1)!.params.get('search')).toBe('SN-7');
      await tick('AST_000007');
      expect(words(dialog())).toContain('المختار: كرسي متحرك AST_000001، كرسي متحرك AST_000007');
      await fill('سبب الإعارة', 'بعد كسر');
      await press('تسليم', dialog());
      expect(writes()[0].body).toMatchObject({ unitIds: ['u1', 'u7'] });
    });

    it('a damaged one is shown and cannot be ticked', async () => {
      const { dialog, words } = await opened(server((req) => (req.url === '/api/inventory/lendable-units' ? [unit(3, { condition: 'Damaged', conditionAr: 'تالف' })] : undefined)));
      const row = [...dialog()!.querySelectorAll('label')].find((l) => words(l).includes('AST_000003'))!;
      expect(row.querySelector('input')!.disabled).toBe(true);
      expect(words(row)).toContain('لا يُعار');
    });

    it('another warehouse starts them again', async () => {
      const { tick, fill, dialog, words, calls } = await opened();
      await tick('AST_000001');
      await fill('من مخزن', 'w2');
      expect(units(calls).at(-1)!.params.get('warehouseId')).toBe('w2');
      expect(words(dialog())).not.toContain('المختار');
      expect(words(dialog())).toContain('لا أجهزة متاحة في هذا المخزن.');
    });

    it('more of them than one page says so', async () => {
      const { dialog, words } = await opened(server((req) => (req.url === '/api/inventory/lendable-units' ? new Rows([unit(1)], 80) : undefined)));
      expect(words(dialog())).toContain('يظهر 1 من 80. ابحث لتصل إلى الباقي.');
    });
  });

  describe('a refusal', () => {
    it('stands beside what it is about, and everything typed stays', async () => {
      const no: Answer = (req) => (req.method === 'POST' ? new Refusal(409, 'الجهاز غير متاح في مخزن هذه الإعارة.', 'Lending.UnitNotAvailable') : undefined);
      const { ready, press, field, dialog, words } = await opened(server(no));
      await ready();
      await press('تسليم', dialog());
      expect(words(dialog()!.querySelector('section[aria-label="الأجهزة"]'))).toContain('الجهاز غير متاح في مخزن هذه الإعارة.');
      expect(field('سبب الإعارة').value).toBe('بعد كسر');
    });

    it('of the hand-over leaves the draft, which opens and says why', async () => {
      const no: Answer = (req) => (req.method === 'PUT' ? new Refusal(409, 'تغيّرت حالة الجهاز.') : undefined);
      const { ready, press, dialog, words, writes } = await opened(server(no));
      await ready();
      await press('تسليم', dialog());
      expect(writes().map((r) => r.method)).toEqual(['POST', 'PUT']);
      expect(TestBed.inject(Router).url).toContain(`open=${NEW.id}`);
      expect(words(dialog())).not.toContain('إعارة جديدة');
      expect(words(dialog()!.querySelector('[role="alert"]'))).toBe('حُفظت الإعارة مسودة ولم تُسلَّم. تغيّرت حالة الجهاز.');
    });
  });

  it('no answer about the hand-over says that it may be done, never that it was not', async () => {
    const { ready, press, dialog, words } = await opened(server((req) => (req.method === 'PUT' ? new Refusal(0, 'x') : undefined)));
    await ready();
    await press('تسليم', dialog());
    expect(words(dialog()!.querySelector('[role="alert"]'))).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون التسليم تم. راجع حالته قبل المحاولة مرة أخرى.');
  });

  it('no answer at all is never «try again» alone: the loan may be saved', async () => {
    const { ready, press, dialog, words } = await opened(server((req) => (req.method === 'POST' ? new Refusal(0, 'x') : undefined)));
    await ready();
    await press('تسليم', dialog());
    expect(words(dialog()!.querySelector('[role="alert"]'))).toBe('انقطع الاتصال قبل وصول الرد، وقد تكون الإعارة حُفظت. راجع «الإعارات» قبل المحاولة مرة أخرى.');
  });

  it('on a phone: what is missing comes into sight, and the receiver’s number has the keys of a phone', async () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent!.trim());
    };
    const { field, press, dialog, settle } = await opened();
    expect(field('هاتف المستلم').getAttribute('type')).toBe('tel');
    seen.length = 0;
    await press('تسليم', dialog());
    // It comes into sight after the next render, which a slow machine can give later than the turns one press waits.
    for (let i = 0; i < 50 && !seen.length; i++) await settle();
    expect(seen).toEqual(['اختر الأسرة.']);
  });

  it('a family that is not active is named and cannot be chosen; from a link it is refused before anything is sent', async () => {
    const GONE = { ...FAMILY, status: 'Inactive', statusAr: 'غير نشطة' };
    const { fill, settle, dialog, words, writes } = await opened(server((req) => (req.url === '/api/families' ? [GONE] : undefined)));
    await fill('الأسرة', 'خالد');
    await new Promise((r) => setTimeout(r, 350));
    await settle();
    const option = dialog()!.querySelector('[role="option"]')!;
    expect(words(option)).toBe('أسرة خالد (BEN_001) — غير نشطة');
    expect(option.getAttribute('aria-disabled')).toBe('true');
    TestBed.resetTestingModule();
    const linked = await opened(server((req) => (req.url === '/api/families/f1' ? GONE : undefined)), '&familyId=f1');
    await linked.press('تسليم', linked.dialog());
    expect(linked.words(linked.dialog())).toContain('الأسرة غير نشطة، ولا تُسجَّل لها إعارة.');
    expect([...writes(), ...linked.writes()]).toEqual([]);
  });

  it('what the server warns of is said after the save', async () => {
    const { ready, press, dialog } = await opened(server((req) => (req.method === 'POST' && req.url === LENDINGS ? { ...NEW, warnings: ['راجع حالة الأسرة.'] } : undefined)));
    await ready();
    await press('تسليم', dialog());
    expect(TestBed.inject(ToastBus).messages().map((m) => plainText(m.text))).toEqual(['سُلِّمت الإعارة LND_000009', 'راجع حالة الأسرة.']);
  });

  it('who may not read the families is told so, and no refused call is made', async () => {
    const { dialog, words, calls } = await opened(server(), '', [View, Manage]);
    expect(words(dialog())).toContain('لا يمكن اختيار أسرة: يلزمك إذن الاطلاع على الأسر.');
    expect(calls.some((c) => c.url.startsWith('/api/families'))).toBe(false);
  });

  it('the national number, the notes and a loan of an earlier day are under «المزيد من التفاصيل»; an earlier one needs no pledge', async () => {
    const { ready, fill, field, press, settle, dialog, words, writes } = await opened(server(asking));
    await ready();
    expect(words(dialog())).not.toContain('الرقم القومي');
    await press('المزيد من التفاصيل', dialog());
    await fill('الرقم القومي للمستلم', '29001011234567');
    await fill('ملاحظات', 'يعاد مع الشاحن');
    field('إعارة سابقة').click();
    await settle();
    await fill('تاريخ الإعارة', dateInputText(day(-10)));
    expect(field('موعد الإرجاع').value).toBe(dateInputText(day(80)));
    await press('تسليم', dialog());
    expect(writes().map((r) => r.body)).toMatchObject([
      { isHistorical: true, lentOn: day(-10), expectedReturnDate: day(80), receiverNationalId: '29001011234567', notes: 'يعاد مع الشاحن' }, { lentOn: day(-10) },
    ]);
  });

  it('a link from a family opens it with that family and member chosen, once', async () => {
    const { dialog, field, words } = await opened(server((req) => (req.url === '/api/families/f1' ? FAMILY : undefined)), '&familyId=f1&memberId=m2');
    expect(words(dialog())).toContain('أسرة خالد (BEN_001)');
    expect(field('الفرد').value).toBe('m2');
    expect(TestBed.inject(Router).url).toBe('/inventory/lending?tab=lendings');
  });

  it('says what the family has now and how it kept its loans, and warns when it is late or suspended', async () => {
    const answer: Answer = (req) => {
      if (req.url === '/api/families') return [{ ...FAMILY, status: 'Suspended', statusAr: 'موقوفة' }];
      return req.url.endsWith('/lendings/summary') ? { ...RECORD, openUnits: 3, overdueUnits: 2 } : undefined;
    };
    const { choose, dialog, words } = await opened(server(answer));
    await choose('الأسرة', 'خالد');
    const figures = [...dialog()!.querySelectorAll('[data-figure]')].map(words);
    expect(figures).toEqual(['لديها الآن3', 'متأخرة2', 'أُعيدت في موعدها4', 'أُعيدت متأخرة0', 'فُقدت0', 'أُعيدت تالفة0']);
    expect(words(dialog())).toContain('الأسرة موقوفة');
    expect(words(dialog())).toContain('لديها أجهزة فات موعدها');
  });
});
