import { InteractivityChecker } from '@angular/cdk/a11y';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
// The page's own chunks, loaded with this file: a test then times no download.
import '@features/employees/list/employees-list';
import '@features/permissions/exceptions/employee-exceptions';
import '@features/permissions/exceptions/expiring-exceptions';
import type { ExpiringOverride } from '@features/permissions/models/permission.model';
import { hubRoutes } from './app.pages';

const RANIA = '0193a000-0000-7000-8000-000000000001';
const HANY = '0193a000-0000-7000-8000-000000000002';
const NAMES: Record<string, [string, string]> = { [RANIA]: ['رانيا', 'كمال'], [HANY]: ['هاني', 'فؤاد'] };

const entry = (permission: string, labelAr: string) => {
  const [module, entity, action] = permission.split('.');
  return { permission, module, entity, action, labelAr, isDangerous: false, impliedBy: null };
};
const CATALOG = [entry('Finance.Funds.View', 'عرض الصناديق'), entry('Inventory.Stock.View', 'عرض الأرصدة')];

/** The end of 30/12/2026 in Cairo, which is two hours ahead in December. */
const GIVEN: ExpiringOverride = {
  employeeId: RANIA, permission: 'Finance.Funds.View', isGranted: true, expiresAt: '2026-12-30T21:59:59+00:00', employeeNameAr: 'رانيا كمال', reason: 'متابعة تحصيل',
};
/** Already 02/01/2027 in Cairo. */
const DENIED: ExpiringOverride = {
  employeeId: HANY, permission: 'Inventory.Stock.View', isGranted: false, expiresAt: '2027-01-01T22:30:00+00:00', employeeNameAr: 'هاني فؤاد', reason: null,
};

const HR = ['HR.Employees.View', 'HR.Employees.AssignRoles', 'Identity.Roles.View'];
const ADMIN = [...HR, 'HR.Employees.AssignPermissions', 'Identity.Roles.AssignPermissions'];
const EXPIRING = '/api/permissions/expiring';

const person = (id: string) => ({
  id, employeeNumber: 'EMP_0004', firstNameAr: NAMES[id][0], lastNameAr: NAMES[id][1], nationalId: '27205212310028', email: null, phoneNumber: null, departmentId: 'd1',
  departmentNameAr: 'الحسابات', hireDate: '2021-02-01', dateOfBirth: '1972-05-21', terminationDate: null, employmentStatus: 'Active', hasSystemAccess: true,
  mustChangePassword: false, notes: null, lockoutEnd: null, address: null, mayManage: true, canHoldRoles: true,
});

/** «الموظفون» through the app's own routes; `server.soon` is what ends soon now. A number is a failure with that status. */
async function open(soon: readonly ExpiringOverride[] | number, { held = ADMIN, catalog = CATALOG as readonly unknown[] | number, url = '/employees', days = null as number | null, rows = [] as readonly object[] } = {}) {
  const server = { soon, catalog, rows };
  // jsdom lays nothing out, so the focus trap is told what can take the focus.
  const focusable = (el: HTMLElement): boolean => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0;
  TestBed.configureTestingModule({
    providers: [
      provideRouter(hubRoutes()),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
      { provide: NavBadgeService, useValue: { count: () => null } },
      { provide: InteractivityChecker, useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: () => false } },
    ],
  });
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const reads: string[] = [];
  const mapOf = (id: string) => {
    const now = typeof server.soon === 'number' ? [] : server.soon;
    return CATALOG.map(({ permission }) => {
      const one = now.find((x) => x.employeeId === id && x.permission === permission);
      const overrideState = !one ? 'Inherited' : one.isGranted ? 'Granted' : 'Denied';
      return { permission, isGranted: !!one?.isGranted, overrideState, grantingRoles: [], expiresAt: one?.expiresAt ?? null, isLapsed: false, reason: one?.reason ?? null, madeByNameAr: null };
    });
  };
  const answer = (url: string): unknown => {
    if (url === '/api/employees') return { items: server.rows, totalCount: server.rows.length, exceptionNoticeDays: days };
    if (url === EXPIRING) return server.soon;
    if (url === '/api/permissions/catalog') return server.catalog;
    const [, id, rest] = /^\/api\/employees\/([^/]+)(\/permissions\/map)?$/.exec(url) ?? [];
    if (!id) return [];
    return rest ? { employeeId: id, permissions: mapOf(id) } : person(id);
  };
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        reads.push(r.request.url);
        if (r.cancelled) continue;
        const body = answer(r.request.url);
        if (typeof body === 'number') r.flush(null, { status: body, statusText: 'x' });
        else r.flush(body as object);
      }
    }
    harness.detectChanges();
  };
  /** What is read: the pieces of text with a space between them. */
  const words = (n: Node): string[] => (n.nodeType === Node.TEXT_NODE ? [n.textContent ?? ''] : [...n.childNodes].flatMap(words));
  const clean = (e: Element | null | undefined): string => (e ? words(e) : []).join(' ').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  const nameOf = (b: Element): string => b.getAttribute('aria-label') ?? clean(b);
  /** The last button of that name: the one of the window on top. A tab's own chunk may still be on its way. */
  const find = async (name: string): Promise<HTMLElement> => {
    let found: HTMLElement | undefined;
    await vi.waitFor(
      async () => {
        await settle();
        found = [...root.querySelectorAll<HTMLElement>('button')].filter((b) => nameOf(b) === name).at(-1);
        if (!found) throw new Error(`no button «${name}» among ${[...root.querySelectorAll('button')].map(nameOf).join(' | ')}`);
      },
      { timeout: 8000, interval: 20 },
    );
    return found!;
  };
  /** As a browser does it: the pressed button has the focus, then it acts. */
  const press = async (name: string): Promise<HTMLElement> => {
    const found = await find(name);
    found.focus();
    found.click();
    await settle();
    return found;
  };
  const escape = async (): Promise<void> => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
  };
  const windows = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[role="dialog"]')];
  // The screens inside the page come in chunks of their own.
  await vi.waitFor(
    async () => {
      await settle();
      expect(root.querySelector('app-employees-list-page')).not.toBeNull();
    },
    { timeout: 8000, interval: 20 },
  );
  await settle();
  return {
    server,
    http,
    root,
    settle,
    find,
    press,
    escape,
    clean,
    windows,
    notice: () => clean(root.querySelector('[data-testid="exceptions-soon"]')),
    titles: () => windows().map((w) => clean(w.querySelector('h2'))),
    rows: () => [...root.querySelectorAll('[data-testid="exception-soon"]')].map(clean),
    asked: (url = EXPIRING) => reads.filter((r) => r === url).length,
  };
}

const many = (n: number): ExpiringOverride[] => Array.from({ length: n }, (_, i) => ({ ...GIVEN, permission: `Finance.Funds.P${i}` }));

/** association_docs#182. */
describe('the notice of the exceptions that end soon, above «الموظفون»', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  it.each([
    [1, 'استثناء واحد ينتهي قريبًا'],
    [2, 'استثناءان ينتهيان قريبًا'],
    [3, '3 استثناءات تنتهي قريبًا'],
    [11, '11 استثناءً ينتهي قريبًا'],
  ])('says how many end soon: %i', async (n, said) => {
    const { notice, windows } = await open(many(n));
    expect(notice()).toBe(`${said} عرض`);
    expect(windows()).toHaveLength(0);
  });

  it.each([
    [1, 7, 'استثناء واحد ينتهي خلال 7 أيام'],
    [2, 1, 'استثناءان ينتهيان خلال يوم'],
    [3, 2, '3 استثناءات تنتهي خلال يومين'],
    [11, 14, '11 استثناءً ينتهي خلال 14 يومًا'],
  ])('says the notice period once the list gives it: %i within %i', async (n, days, said) => {
    const { notice } = await open(many(n), { days });
    expect(notice()).toBe(`${said} عرض`);
  });

  it('its window says the period too, and what comes after the last day', async () => {
    const o = await open([GIVEN], { days: 7 });
    await o.press('عرض');
    expect(o.clean(o.windows()[0].querySelector('[data-testid="drawer-meta"]'))).toBe('خلال 7 أيام. بعدها يعود الموظف إلى صلاحيات أدواره.');
  });

  it('is not there when none ends soon', async () => {
    const { notice, asked } = await open([]);
    expect(asked()).toBe(1);
    expect(notice()).toBe('');
  });

  it('is not there, and nothing is asked, for who may not manage exceptions', async () => {
    const { notice, asked } = await open([GIVEN], { held: HR });
    expect(notice()).toBe('');
    expect(asked()).toBe(0);
    expect(asked('/api/permissions/catalog')).toBe(0);
  });

  it('a failed read says so, and is asked again', async () => {
    const o = await open(500);
    expect(o.clean(o.root.querySelector('[role="alert"]'))).toContain('تعذّر تحميل الاستثناءات التي تنتهي قريبًا.');
    o.server.soon = [GIVEN];
    await o.press('إعادة المحاولة');
    expect(o.notice()).toContain('استثناء واحد ينتهي قريبًا');
  });

  describe('its window', () => {
    const TITLE = 'استثناءات تنتهي قريبًا';
    const ROW = 'رانيا كمال ممنوحة عرض الصناديق · متابعة تحصيل ينتهي 30/12/2026';

    it('opens at the side with the person, the permission in Arabic, given or denied, the reason and the last day of each', async () => {
      const { press, titles, rows, windows, root } = await open([GIVEN, DENIED]);
      await press('عرض');
      expect(titles()).toEqual([TITLE]);
      expect(windows()[0].classList).toContain('ams-drawer');
      expect(root.querySelector('.ams-dialog')).toBeNull();
      expect(rows()).toEqual([ROW, 'هاني فؤاد ممنوعة عرض الأرصدة ينتهي 02/01/2027']);
    });

    it('never shows the code of a permission: «—» when the names did not come, which it says', async () => {
      const o = await open([GIVEN], { catalog: 500 });
      await o.press('عرض');
      expect(o.rows()).toEqual(['رانيا كمال ممنوحة — · متابعة تحصيل ينتهي 30/12/2026']);
      expect(o.clean(o.windows()[0].querySelector('[role="alert"]'))).toContain('تعذّر تحميل أسماء الصلاحيات.');
      o.server.catalog = CATALOG;
      await o.press('إعادة المحاولة');
      expect(o.rows()).toEqual([ROW]);
    });

    it('a row opens the person at «الصلاحيات الخاصة»; closing them comes back to the list and the row, then to the notice', async () => {
      const { press, find, titles, windows, clean, escape, root } = await open([GIVEN, DENIED]);
      const show = await press('عرض');
      const row = await press('رانيا كمال');
      expect(titles()).toEqual([TITLE, 'رانيا كمال']);
      const person = windows()[1];
      expect(clean(person.querySelector('[role="tab"][aria-selected="true"]'))).toBe('الصلاحيات الخاصة');
      await find('إلغاء الاستثناء: عرض الصناديق');
      expect(clean(person.querySelector('[data-testid="exception"]'))).toContain('عرض الصناديق ممنوحة');
      await escape();
      expect(titles()).toEqual([TITLE]);
      expect(document.activeElement).toBe(row);
      await escape();
      expect(titles()).toEqual([]);
      expect(document.activeElement).toBe(show);
      expect(root.querySelector('[data-testid="exceptions-soon"]')).not.toBeNull();
    });

    it('is read again after an exception is cancelled in the window of the person, and the focus stays in the list', async () => {
      const o = await open([GIVEN, DENIED]);
      await o.press('عرض');
      await o.press('رانيا كمال');
      await o.press('إلغاء الاستثناء: عرض الصناديق');
      await o.press('إلغاء الاستثناء');
      // The notice, and the window of the person for what they need now.
      expect(o.asked()).toBe(2);
      o.server.soon = [DENIED];
      o.http.expectOne({ method: 'DELETE', url: `/api/employees/${RANIA}/permissions/Finance.Funds.View` }).flush(null);
      await o.settle();
      expect(o.asked()).toBe(4);
      expect(o.notice()).toContain('استثناء واحد ينتهي قريبًا');
      expect(o.rows()).toEqual(['هاني فؤاد ممنوعة عرض الأرصدة ينتهي 02/01/2027']);
      await o.escape();
      expect(o.titles()).toEqual([TITLE]);
      expect(o.windows()[0].contains(document.activeElement)).toBe(true);
    });

    it('is read again after a new exception is saved', async () => {
      const o = await open([GIVEN]);
      await o.press('عرض');
      await o.press('رانيا كمال');
      await o.press('استثناء جديد');
      const form = o.windows().at(-1)!;
      form.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      const reason = form.querySelector('textarea')!;
      reason.value = 'جرد آخر السنة';
      reason.dispatchEvent(new Event('input'));
      await o.settle();
      await o.press('منح');
      // The notice, and the window of the person for what they need now.
      expect(o.asked()).toBe(2);
      o.server.soon = [GIVEN, { ...DENIED, employeeId: RANIA, employeeNameAr: 'رانيا كمال', isGranted: true, reason: 'جرد آخر السنة' }];
      o.http.expectOne({ method: 'POST', url: `/api/employees/${RANIA}/permissions/batch` }).flush(null);
      await o.settle();
      expect(o.asked()).toBe(4);
      expect(o.notice()).toContain('استثناءان ينتهيان قريبًا');
      expect(o.rows()[1]).toContain('عرض الأرصدة · جرد آخر السنة');
    });

    it('with none left the notice goes, and the window says so', async () => {
      const o = await open([GIVEN]);
      await o.press('عرض');
      await o.press('رانيا كمال');
      await o.press('إلغاء الاستثناء: عرض الصناديق');
      await o.press('إلغاء الاستثناء');
      o.server.soon = [];
      o.http.expectOne({ method: 'DELETE', url: `/api/employees/${RANIA}/permissions/Finance.Funds.View` }).flush(null);
      await o.settle();
      await o.escape();
      expect(o.notice()).toBe('');
      expect(o.titles()).toEqual([TITLE]);
      expect(o.clean(o.windows()[0])).toContain('لا استثناءات تنتهي قريبًا.');
    });
  });

  it('the row of the person says it too, and no more once the exception is cancelled; so does the top of their window', async () => {
    const row = {
      id: RANIA, employeeNumber: 'EMP_0009', fullNameAr: 'رانيا كمال', departmentNameAr: 'الكفالات', employmentStatus: 'Active', hasSystemAccess: true,
      hasRole: true, roleNamesAr: ['مسؤول الكفالات'], lockoutEnd: null, mustChangePassword: false, exceptionEndsAt: GIVEN.expiresAt as string | null, mayManage: true,
    };
    const o = await open([GIVEN], { rows: [row], days: 7, held: ADMIN.filter((p) => p !== 'HR.Employees.AssignRoles') });
    const need = (): string => o.clean(o.root.querySelector('tbody td:last-child'));
    expect(need()).toBe('استثناء ينتهي 30/12 عرض');
    await o.press('عرض: رانيا كمال');
    await o.find('إلغاء الاستثناء: عرض الصناديق');
    await o.press('الملف');
    const top = (): string => o.clean(o.windows()[0].querySelector('[data-testid="employee-needs"]'));
    expect(top()).toBe('استثناء «عرض الصناديق» ينتهي 30/12/2026 عرض');
    await o.press('الصلاحيات الخاصة');
    await o.press('إلغاء الاستثناء: عرض الصناديق');
    await o.press('إلغاء الاستثناء');
    o.server.soon = [];
    o.server.rows = [{ ...row, exceptionEndsAt: null }];
    o.http.expectOne({ method: 'DELETE', url: `/api/employees/${RANIA}/permissions/Finance.Funds.View` }).flush(null);
    await o.settle();
    await o.press('الملف');
    expect(top()).toBe('');
    expect(need()).toBe('');
  });

  it('a person opened from an address starts at «الملف», as before', async () => {
    const o = await open([GIVEN], { url: `/employees?open=${RANIA}` });
    expect(o.titles()).toEqual(['رانيا كمال']);
    expect(o.clean(o.windows()[0].querySelector('[role="tab"][aria-selected="true"]'))).toBe('الملف');
  });
});
