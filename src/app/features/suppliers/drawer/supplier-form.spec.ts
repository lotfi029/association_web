import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SuppliersListPage } from '../list/suppliers-list';
import { MANAGER, refuse, screen, STOREKEEPER, suppliersWorld, type SuppliersWorld, words } from '../supplier.fixture';

/** «مورد جديد» and «تعديل» through the real page; only the wire is faked. */
describe("a supplier's form", () => {
  let world: SuppliersWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const form = (): HTMLElement => root().querySelector<HTMLElement>('[data-testid="supplier-form"]')!;
  const url = (): string => decodeURIComponent(TestBed.inject(Router).url);

  beforeEach(() => {
    screen();
    world = suppliersWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(held: readonly string[], query = ''): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'suppliers', component: SuppliersListPage }]), ...world.providers(held)] });
    harness = await RouterTestingHarness.create(`/suppliers${query}`);
    await settle();
  }
  const press = async (text: string, within: HTMLElement = root()): Promise<void> => {
    const button = [...within.querySelectorAll('button')].find((b) => words(b) === text);
    if (!button) throw new Error(`no button «${text}» in ${[...within.querySelectorAll('button')].map(words).join(' | ')}`);
    button.click();
    await settle();
  };
  const field = (label: string): HTMLInputElement => {
    const l = [...form().querySelectorAll('label')].find((x) => words(x).startsWith(label));
    if (!l) throw new Error(`no field «${label}» in ${[...form().querySelectorAll('label')].map(words).join(' | ')}`);
    return form().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const input = field(label);
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };

  it('a new supplier needs only its name; it is a vendor, and its window opens', async () => {
    await open(MANAGER);
    await press('مورد جديد');
    await press('حفظ', form());
    expect(words(form())).toContain('اكتب اسم المورد.');
    expect(world.sent()).toEqual([]);
    await type('اسم المورد', ' شركة جديدة ');
    await type('الهاتف', '01001234599');
    await press('حفظ', form());
    expect(world.sent()).toEqual([
      'POST /api/suppliers {"nameAr":"شركة جديدة","supplierType":"Vendor","phone":"01001234599","email":null,"address":null,"contactPerson":null,"taxNumber":null,"notes":null}',
    ]);
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(words(root().querySelector('[role="dialog"] h2'))).toBe('شركة جديدة');
    }, { timeout: 4000, interval: 20 });
    expect(url()).toBe('/suppliers?open=made');
  });

  it.each([
    ['the type was stopped', 409, 'SupplierType.Inactive', 'نوع المورد غير نشط.', undefined],
    ['the type is not there', 404, 'SupplierType.NotFound', 'نوع المورد غير موجود.', undefined],
    ['the type is checked', 400, 'Validation.Failed', 'اختر نوع المورد.', { SupplierType: ['اختر نوع المورد.'] }],
  ])('a new supplier that is refused for its type, which the form does not show, says so under the form: %s', async (_, status, title, said, errors) => {
    await open(MANAGER);
    await press('مورد جديد');
    world.answer = (req) => (req.method === 'POST' ? refuse(status, title, said, errors) : null);
    await type('اسم المورد', 'شركة جديدة');
    await press('حفظ', form());
    expect([...form().querySelectorAll('[role="alert"]')].map(words)).toEqual([said]);
    expect(field('اسم المورد').value).toBe('شركة جديدة');
  });

  it('what is said under the form is brought into sight', async () => {
    const shown: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { shown.push(words(this)); };
    try {
      await open(MANAGER);
      await press('مورد جديد');
      world.answer = (req) => (req.method === 'POST' ? refuse(409, 'SupplierType.Inactive', 'نوع المورد غير نشط.') : null);
      await type('اسم المورد', 'شركة جديدة');
      await press('المزيد من التفاصيل', form());
      await press('حفظ', form());
      expect(shown).toContain('نوع المورد غير نشط.');
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('an edit starts from what the supplier has, sends every field, and says what the server refuses beside its field', async () => {
    await open(MANAGER, '?open=valley');
    await press('تعديل');
    expect(['اسم المورد', 'الهاتف', 'مسؤول التواصل', 'البريد', 'العنوان', 'الرقم الضريبي', 'ملاحظات', 'النوع'].map((l) => field(l).value)).toEqual([
      'شركة الوادي للأغذية', '010 0123-4501', 'حسام فتحي', 'valley@example.org', 'شارع النيل', '123-456', 'التوريد صباحًا', 'Vendor',
    ]);
    world.answer = (req) => (req.method === 'PUT' ? refuse(409, 'Supplier.HasSponsorships', 'المورد مذكور في أوامر مفتوحة.') : null);
    await type('النوع', 'DonorIndividual');
    await press('حفظ', form());
    expect(words(form())).toContain('المورد مذكور في أوامر مفتوحة.');
    expect(field('النوع').getAttribute('aria-invalid')).toBe('true');
    world.answer = () => null;
    await type('النوع', 'Vendor');
    await type('العنوان', 'شارع البحر');
    await press('حفظ', form());
    expect(world.sent().at(-1)).toBe(
      'PUT /api/suppliers/valley {"nameAr":"شركة الوادي للأغذية","supplierType":"Vendor","phone":"010 0123-4501","email":"valley@example.org","address":"شارع البحر","contactPerson":"حسام فتحي","taxNumber":"123-456","notes":"التوريد صباحًا"}',
    );
    expect(form()).toBeNull();
    expect(words(root().querySelector('[data-testid="supplier-facts"]'))).toContain('شارع البحر');
  });

  it('«الجمعية» keeps its type and is never stopped; who may not write suppliers has no button', async () => {
    Object.assign(world.suppliers[0], { isSystem: true });
    await open(MANAGER, '?open=valley');
    expect([...root().querySelectorAll('[role="dialog"] button')].map(words)).not.toContain('إيقاف');
    await press('تعديل');
    expect(field('النوع').disabled).toBe(true);
    TestBed.resetTestingModule();
    await open(STOREKEEPER, '?open=valley');
    const buttons = [...root().querySelectorAll('button')].map(words);
    expect(buttons.filter((b) => ['مورد جديد', 'تعديل', 'إيقاف'].includes(b))).toEqual([]);
  });
});
