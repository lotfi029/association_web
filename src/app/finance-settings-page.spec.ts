import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { LEGACY_ROUTES } from '@core/router/legacy-routes';
import { reader, refusal, screen, words } from '@features/kitchen/meals-out/hand-out.fixture';
// The sections' chunks, loaded with this file: a test then times no download, only the page.
import '@features/finance/categories/categories-list';
import '@features/finance/loans/setup/loan-places-section';
import '@features/finance/loans/setup/loan-projects-section';
import '@features/finance/loans/setup/loan-types-section';
import '@features/finance/settings/finance-settings-page';
import { hubRoutes } from './app.pages';

@Component({ template: '' })
class Blank {}

const CATEGORIES = '/api/finance/categories';
const LOANS = '/api/finance/loans';
const PRODUCTS = `${LOANS}/products`;
const DAYS = `${LOANS}/settings`;
const CENTERS = `${LOANS}/centers`;
const VILLAGES = `${LOANS}/villages`;
const PROJECTS = `${LOANS}/projects`;
const SETTINGS = '/api/finance/settings';

const CATEGORIES_VIEW = 'Finance.Categories.View';
const LOANS_VIEW = 'Finance.Loans.View';
const SETTINGS_MANAGE = 'Finance.Settings.Manage';
const ADMIN = [CATEGORIES_VIEW, 'Finance.Categories.Manage', LOANS_VIEW, 'Finance.Loans.Setup', SETTINGS_MANAGE];

const ALL_SECTIONS = ['بنود الإيرادات والمصروفات', 'أنواع التمويل', 'المشروعات', 'المراكز والقرى', 'إعدادات الحسابات'];

const CATEGORY = { id: 'c1', code: 'DON', nameAr: 'تبرعات', direction: 'Income', appliesTo: 'AnyFund', parentId: null, isActive: true, isSystem: false };
const PRODUCT = {
  id: 'p1', nameAr: 'ماشية', amount: 12000, discountRate: 0.1, discountAmount: 1200, months: 12, netDue: 10800, installment: 900, lastInstallment: 900, notes: null,
  isLocked: false, isActive: true, borrowerCount: 0, collected: 0, remaining: 0,
};
const CENTER = { id: 'k1', nameAr: 'إبشواي', isActive: true };
const VILLAGE = { id: 'v1', centerId: 'k1', centerNameAr: 'إبشواي', nameAr: 'النزلة', isActive: true };
const PROJECT = { id: 'j1', nameAr: 'تربية ماشية', isActive: true };
const setting = (key: string, value: string) => ({ key, value, description: 'x' });
const DOWN = 'down';
const VALUES = [setting('Finance.Loans.DaysToExecution', '7'), setting('Finance.Loans.LateGraceDays', '5'), setting('Finance.CashDenominations', '200,100')];

/** «إعدادات الحسابات» as a person uses it: the real route, sections and redirects, and only the server answered here. */
describe('the finance settings', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const root = (): HTMLElement => harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const page = reader(root, settle);
  const url = (): string => TestBed.inject(Router).url;
  const sections = (): string[] => page.all('[data-testid="section-list"] [data-section]').map(words);
  const current = (): string => words(root().querySelector('[data-testid="section-list"] [aria-current="page"]'));
  const asks = (): boolean => page.all('[role="dialog"] h2, [role="dialog"] h3').map(words).includes('تغييرات لم تُحفظ');

  beforeEach(() => {
    localStorage.clear();
    screen();
  });
  afterEach(() => TestBed.resetTestingModule());

  async function open(held: readonly string[], to: string, over: Readonly<Record<string, unknown>> = {}): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...LEGACY_ROUTES, ...hubRoutes().filter((r) => r.path === 'finance/settings'), { path: '**', component: Blank }], withRouterConfig({ canceledNavigationResolution: 'computed' })),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { employeeId: signal('e1'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      ],
    });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
    await harness.navigateByUrl(to);
    await vi.waitFor(async () => {
      await settle();
      if (!root().querySelector('.hub__panel--side > *') && url() !== '/not-authorized') throw new Error(`nothing opened at ${url()}`);
    }, 8000);
    await answer(over);
  }

  /** Answers every open read by its address, `over` in the place of the usual body; `DOWN` is a failure of the server. */
  async function answer(over: Readonly<Record<string, unknown>> = {}): Promise<void> {
    const bodies: Record<string, unknown> = {
      [CATEGORIES]: [CATEGORY], [PRODUCTS]: [PRODUCT], [DAYS]: { daysToExecution: 7, lateGraceDays: 5 }, [CENTERS]: [CENTER], [VILLAGES]: [VILLAGE], [PROJECTS]: [PROJECT],
      [SETTINGS]: VALUES, ...over,
    };
    await settle();
    for (const [address, body] of Object.entries(bodies)) http.match((r) => r.method === 'GET' && r.url === address).forEach((r) => (body === DOWN ? r.flush(null, { status: 500, statusText: 'x' }) : r.flush(body as object)));
    await settle();
  }
  const sent = (method: string, address: string) => http.expectOne({ method, url: address });

  describe('the sections', () => {
    it('are five, listed at the side, and picking one puts it in the address', async () => {
      await open(ADMIN, '/finance/settings');
      expect(words(root().querySelector('ams-page-header h1'))).toBe('إعدادات الحسابات');
      expect(sections()).toEqual(ALL_SECTIONS);
      expect(current()).toBe('بنود الإيرادات والمصروفات');
      await page.press('المشروعات');
      expect(url()).toBe('/finance/settings?tab=projects');
      expect(current()).toBe('المشروعات');
    });

    it.each([
      [[CATEGORIES_VIEW], ['بنود الإيرادات والمصروفات']],
      [[LOANS_VIEW], ['أنواع التمويل', 'المشروعات', 'المراكز والقرى']],
      [[SETTINGS_MANAGE], ['إعدادات الحسابات']],
    ])('show only to who may open them: %s', async (held, seen) => {
      await open(held, '/finance/settings');
      expect(sections()).toEqual(seen);
      expect(current()).toBe(seen[0]);
    });

    it('a section that is not theirs is refused, and nothing of it is read', async () => {
      await open([CATEGORIES_VIEW], '/finance/settings?tab=loan-types');
      expect(url()).toBe('/not-authorized');
      http.expectNone(PRODUCTS);
    });

    it('who may open none of them is refused the address itself', async () => {
      await open(['Finance.Funds.View'], '/finance/settings');
      expect(url()).toBe('/not-authorized');
      http.expectNone(CATEGORIES);
    });

    it.each([
      ['/finance/settings?tab=categories', 'بنود الإيرادات والمصروفات'],
      ['/finance/categories', 'بنود الإيرادات والمصروفات'],
      ['/settings?s=categories', 'بنود الإيرادات والمصروفات'],
      ['/finance/loans?tab=setup', 'أنواع التمويل'],
      ['/finance/settings?tab=settings', 'إعدادات الحسابات'],
      ['/settings?s=finance', 'إعدادات الحسابات'],
    ])('%s opens «%s»', async (from, section) => {
      await open(ADMIN, from);
      expect(current()).toBe(section);
    });
  });

  it('a loan type shows every one of its figures, each with its label, and its three buttons', async () => {
    const used = { ...PRODUCT, isLocked: true, borrowerCount: 3, collected: 1800, remaining: 30600 };
    await open(ADMIN, '/finance/settings?tab=loan-types', { [PRODUCTS]: [used] });
    const row = root().querySelector('[data-testid="products-table"] tr[data-row-id="p1"]')!;
    expect(words(row)).toContain('ماشية');
    const facts = [...row.querySelectorAll('dl > div')].map((d) => [words(d.querySelector('dt')), words(d.querySelector('dd'))]);
    expect(facts.map(([label]) => label)).toEqual(['القيمة', 'الخصم', 'الشهور', 'صافي المستحق', 'القسط المقرر', 'المستفيدون', 'المحصل', 'المتبقي']);
    for (const [i, figure] of ['12,000.00', '10', '12', '10,800.00', '900.00', '3', '1,800.00', '30,600.00'].entries()) expect(facts[i][1]).toContain(figure);
    expect([...row.querySelectorAll('ams-pill')].map(words)).toEqual(['🔒 مستخدم', 'نشط']);
    expect([...row.querySelectorAll('button')].map(words)).toEqual(['تعديل', 'نسخ كنوع جديد', 'إيقاف']);
  });

  describe('the loan days', () => {
    const TO_EXECUTION = 'عدد الأيام من التسجيل حتى التنفيذ';
    const GRACE = 'أيام السماح قبل اعتبار القسط متأخرًا';

    it('are set with the loan types, in one save', async () => {
      await open(ADMIN, '/finance/settings?tab=loan-types');
      expect([page.field(TO_EXECUTION).value, page.field(GRACE).value]).toEqual(['7', '5']);
      await page.type(page.field(GRACE), '10');
      await page.press('حفظ أيام القرض');
      const call = sent('PUT', DAYS);
      expect(call.request.body).toEqual({ daysToExecution: 7, lateGraceDays: 10 });
      call.flush(null);
      await settle();
      expect(words(page.byId('settings-saved'))).toBe('تم الحفظ');
      expect(page.field(GRACE).value).toBe('10');
    });

    it('are not among the finance settings, which say where they are', async () => {
      await open(ADMIN, '/finance/settings?tab=settings');
      expect(page.all('[data-setting]').map((r) => r.getAttribute('data-setting'))).toEqual(['Finance.CashDenominations']);
      expect(page.byId('loan-days-link')!.getAttribute('href')).toBe('/finance/settings?tab=loan-types');
    });

    it('a cleared field is not sent; a refusal shows the server\'s sentence and keeps what is typed', async () => {
      await open(ADMIN, '/finance/settings?tab=loan-types');
      await page.type(page.field(GRACE), '');
      await page.press('حفظ أيام القرض');
      http.expectNone({ method: 'PUT', url: DAYS });
      expect(words(page.byId('loan-days'))).toContain('اكتب عدد الأيام رقمًا صحيحًا');
      await page.type(page.field(GRACE), '900');
      await page.press('حفظ أيام القرض');
      const { body, options } = refusal('Loan.SettingsInvalid', 'أيام السماح من 0 إلى 365.');
      sent('PUT', DAYS).flush(body, options);
      await settle();
      expect(words(page.byId('loan-days'))).toContain('أيام السماح من 0 إلى 365.');
      expect(page.field(GRACE).value).toBe('900');
    });

    it('a reader sees them and changes nothing', async () => {
      await open([LOANS_VIEW], '/finance/settings?tab=loan-types');
      expect(page.field(GRACE).disabled).toBe(true);
      for (const label of ['حفظ أيام القرض', 'نوع تمويل جديد', 'تعديل', 'إيقاف']) expect(page.buttons()).not.toContain(label);
    });
  });

  describe('«ابدأ هنا»: each address opens its form, once', () => {
    it('a type', async () => {
      await open(ADMIN, '/finance/settings?tab=loan-types&new=1');
      expect(page.byId('product-quick')).not.toBeNull();
      expect(url()).toBe('/finance/settings?tab=loan-types');
    });

    it('a project, saved from its window', async () => {
      await open(ADMIN, '/finance/settings?tab=projects&new=1');
      expect(url()).toBe('/finance/settings?tab=projects');
      await page.press('حفظ المشروع');
      expect(words(page.byId('project-form'))).toContain('اسم المشروع مطلوب.');
      await page.type(page.field('اسم المشروع'), ' ورشة ');
      await page.press('حفظ المشروع');
      const call = sent('POST', PROJECTS);
      expect(call.request.body).toEqual({ nameAr: 'ورشة' });
      call.flush({ id: 'j2' });
      await answer({ [PROJECTS]: [PROJECT, { id: 'j2', nameAr: 'ورشة', isActive: true }] });
      expect(page.byId('project-form')).toBeNull();
      expect(page.all('[data-row-id]')).toHaveLength(2);
    });

    it('a centre when every one has a village', async () => {
      await open(ADMIN, '/finance/settings?tab=centers&new=1');
      await page.type(page.field('اسم المركز'), 'سنورس');
      await page.press('حفظ المركز');
      expect(sent('POST', CENTERS).request.body).toEqual({ nameAr: 'سنورس' });
    });

    it('a village when a centre has none', async () => {
      await open(ADMIN, '/finance/settings?tab=centers&new=1', { [VILLAGES]: [] });
      await page.type(page.field('اسم القرية'), 'النزلة');
      await page.press('حفظ القرية');
      expect(sent('POST', VILLAGES).request.body).toEqual({ centerId: 'k1', nameAr: 'النزلة' });
    });

    it('opens nothing for who may only read', async () => {
      await open([LOANS_VIEW], '/finance/settings?tab=projects&new=1');
      expect(page.byId('project-form')).toBeNull();
      expect(url()).toBe('/finance/settings?tab=projects');
    });
  });

  describe('the lists', () => {
    it('a project is renamed and stopped from its row', async () => {
      await open(ADMIN, '/finance/settings?tab=projects');
      await page.press('تعديل');
      await page.type(page.field('اسم المشروع'), 'ماشية');
      await page.press('حفظ المشروع');
      const rename = sent('PUT', `${PROJECTS}/j1`);
      expect(rename.request.body).toEqual({ nameAr: 'ماشية' });
      rename.flush(null);
      await answer();
      await page.press('إيقاف');
      expect(sent('POST', `${PROJECTS}/j1/status`).request.body).toEqual({ isActive: false });
    });

    it('a village keeps its centre when it is renamed, and is stopped', async () => {
      await open(ADMIN, '/finance/settings?tab=centers');
      const row = (): HTMLElement => root().querySelector<HTMLElement>('[data-village="النزلة"]')!;
      const press = async (label: string): Promise<void> => {
        [...row().querySelectorAll('button')].find((b) => words(b) === label)!.click();
        await settle();
      };
      await press('تعديل');
      await page.type(page.field('اسم القرية'), 'العجميين');
      await page.press('حفظ القرية');
      const rename = sent('PUT', `${VILLAGES}/v1`);
      expect(rename.request.body).toEqual({ centerId: 'k1', nameAr: 'العجميين' });
      rename.flush(null);
      await answer();
      await press('إيقاف');
      expect(sent('POST', `${VILLAGES}/v1/status`).request.body).toEqual({ isActive: false });
    });

    it('the search finds a centre by one of its villages', async () => {
      await open(ADMIN, '/finance/settings?tab=centers');
      const search = root().querySelector<HTMLInputElement>('input[type="search"][aria-label="بحث"]')!;
      expect(search.placeholder).toBe('ابحث باسم المركز أو القرية');
      await page.type(search, 'النزله');
      expect(page.all('[data-center]')).toHaveLength(1);
      await page.type(search, 'سنورس');
      expect(words(root())).toContain('لا نتائج للبحث.');
    });

    it('a new category opens in its own window after it is saved', async () => {
      await open(ADMIN, '/finance/settings?tab=categories');
      await page.press('بند جديد');
      await page.type(page.field('الكود'), 'NEW');
      await page.type(page.field('الاسم'), 'بند');
      await page.press('إنشاء البند');
      sent('POST', CATEGORIES).flush({ id: 'c2' });
      await answer({ [CATEGORIES]: [CATEGORY, { ...CATEGORY, id: 'c2', code: 'NEW', nameAr: 'بند' }] });
      expect(asks()).toBe(false);
      expect(url()).toBe('/finance/settings?tab=categories&open=c2');
    });

    it('a failed read says so and is tried again', async () => {
      await open(ADMIN, '/finance/settings?tab=projects', { [PROJECTS]: DOWN });
      expect(words(root())).toContain('تعذّر تحميل المشروعات.');
      await page.press('إعادة المحاولة');
      await answer();
      expect(page.all('[data-row-id]')).toHaveLength(1);
    });
  });

  describe('leaving with something typed', () => {
    /** Each section → what is typed in it. */
    const typed: readonly (readonly [string, () => Promise<void>])[] = [
      ['categories', async () => {
        await page.press('بند جديد');
        await page.type(page.field('الكود'), 'X');
      }],
      ['loan-types', () => page.type(page.field('أيام السماح قبل اعتبار القسط متأخرًا'), '9')],
      ['projects', async () => {
        await page.press('مشروع جديد');
        await page.type(page.field('اسم المشروع'), 'ورشة');
      }],
      ['centers', async () => {
        await page.press('مركز جديد');
        await page.type(page.field('اسم المركز'), 'سنورس');
      }],
      ['settings', () => page.type(root().querySelector<HTMLInputElement>('[data-setting="Finance.CashDenominations"] input')!, '50')],
    ];

    it.each(typed)('«%s» asks before another section; staying keeps the page, leaving goes on', async (tab, change) => {
      const here = `/finance/settings?tab=${tab}`;
      const other = tab === 'projects' ? 'categories' : 'projects';
      const pick = async (): Promise<void> => {
        root().querySelector<HTMLElement>(`[data-section="${other}"]`)!.click();
        await settle();
      };
      await open(ADMIN, here);
      await change();
      await pick();
      expect(asks()).toBe(true);
      expect(url()).toBe(here);
      await page.press('متابعة التعديل');
      expect(url()).toBe(here);
      await pick();
      await page.press('تجاهل التغييرات');
      expect(url()).toBe(`/finance/settings?tab=${other}`);
    });

    it('a type\'s window asks too, new or being edited', async () => {
      await open(ADMIN, '/finance/settings?tab=loan-types');
      await page.press('تعديل');
      await page.type(page.field('اسم التمويل'), 'ماشية كبيرة');
      void TestBed.inject(Router).navigateByUrl('/home');
      await settle();
      expect(asks()).toBe(true);
      expect(url()).toBe('/finance/settings?tab=loan-types');
      await page.press('تجاهل التغييرات');
      expect(url()).toBe('/home');
    });

    it('another page asks, and nothing is asked when nothing was typed', async () => {
      await open(ADMIN, '/finance/settings?tab=projects');
      await page.press('مشروع جديد');
      void TestBed.inject(Router).navigateByUrl('/home');
      await settle();
      expect(asks()).toBe(false);
      expect(url()).toBe('/home');
    });
  });
});
