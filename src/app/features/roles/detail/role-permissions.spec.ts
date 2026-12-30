import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import { RoleWrites } from '@data/hr/role-writes';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { NARROW_QUERY } from '@util/media';
import type { PermissionCatalogEntry, RoleDetail, RoleMember } from '../models/role.model';
import { RolePage } from '../page/role-page';

const permission = (name: string, labelAr: string, impliedBy: string | null = null, isDangerous = false): PermissionCatalogEntry => {
  const [module, entity, action] = name.split('.');
  return { permission: name, module, entity, action, labelAr, isDangerous, impliedBy };
};
const CATALOG: readonly PermissionCatalogEntry[] = [
  permission('Finance.Funds.Manage', 'إدارة الصناديق', 'Finance.Funds.View'),
  permission('Finance.Funds.View', 'عرض الصناديق'),
  permission('Finance.Loans.View', 'عرض القروض'),
  permission('Finance.Loans.WriteOff', 'إعدام قرض', 'Finance.Loans.View', true),
  permission('HR.Employees.Update', 'تعديل موظف', 'HR.Employees.View'),
  permission('HR.Employees.View', 'عرض الموظفين'),
  permission('Identity.Roles.AssignPermissions', 'إسناد الصلاحيات لدور', 'Identity.Roles.View', true),
  permission('Identity.Roles.View', 'عرض الأدوار'),
  // A chain of three: receiving more needs submitting, which needs viewing.
  permission('Inventory.Receipts.OverReceive', 'استلام أكثر من المتبقي', 'Inventory.StockEntries.Submit'),
  permission('Inventory.StockEntries.Submit', 'تسجيل حركة', 'Inventory.StockEntries.View'),
  permission('Inventory.StockEntries.View', 'عرض الحركات'),
];
/** Two of the four finance permissions (one given, one it brings), one of the two of HR. */
const FINANCE: RoleDetail = {
  id: 'r-fin', version: '0', name: 'FinanceManager', nameAr: 'مدير مالي', description: null, isSystemRole: false, area: 'Finance', isDefault: true, matchesDefault: true, defaultPermissions: ['Finance.Funds.Manage', 'HR.Employees.View'],
  permissions: ['Finance.Funds.Manage', 'HR.Employees.View'],
  effectivePermissions: ['Finance.Funds.Manage', 'Finance.Funds.View', 'HR.Employees.View'],
};
const member = (employeeId: string): RoleMember => ({
  employeeId, employeeNumber: 'EMP_0004', firstNameAr: 'منى', lastNameAr: 'السيد', employmentStatus: 'Active', hasSystemAccess: true, departmentNameAr: 'الحسابات', mayOpen: false,
});

const READER = ['Identity.Roles.View'];
const EDITOR = [...READER, 'Identity.Roles.Update'];
const ADMIN = [...EDITOR, 'Identity.Roles.AssignPermissions'];

interface Setup {
  readonly held?: readonly string[];
  readonly role?: RoleDetail;
  readonly members?: readonly RoleMember[];
  readonly phone?: boolean;
}

const realMatchMedia = window.matchMedia;

async function open({ held = ADMIN, role = FINANCE, members = [member('e1'), member('e2'), member('e3')], phone = false }: Setup = {}) {
  window.matchMedia = ((query: string) => ({ matches: phone && query === NARROW_QUERY, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
  let stored = role;
  let refused = 0;
  let refusal: object = { title: 'x' };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        { path: 'roles/:id', component: RolePage, canDeactivate: [leaveGuard], providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }] },
        { path: 'roles', children: [] },
        { path: 'employees', children: [] },
      ]),
      { provide: PermissionService, useValue: { employeeId: signal('me'), has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    ],
  });
  const harness = await RouterTestingHarness.create(`/roles/${role.id}`);
  const http = TestBed.inject(HttpTestingController);
  const root = harness.fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const r of http.match((q) => q.method === 'GET')) {
        if (r.cancelled) continue;
        const path = r.request.url;
        if (refused && path === `/api/roles/${role.id}`) r.flush(refusal, { status: refused, statusText: 'x' });
        else r.flush(path === '/api/permissions/catalog' ? CATALOG : path === '/api/roles' ? [stored] : path.endsWith('/members') ? members : stored);
      }
    }
    harness.detectChanges();
  };
  await settle();

  const clean = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const all = (selector: string, from: ParentNode = root): HTMLElement[] => [...from.querySelectorAll<HTMLElement>(selector)];
  const name = (b: Element): string => b.getAttribute('aria-label') ?? clean(b);
  const button = (label: string, from: ParentNode = root): HTMLButtonElement | undefined => all('button', from).find((b) => name(b) === label) as HTMLButtonElement | undefined;
  const window_ = (): HTMLElement | null => all('[role="dialog"]').at(-1) ?? null;
  const press = async (label: string, from: ParentNode = root): Promise<void> => {
    const found = button(label, from);
    if (!found) throw new Error(`no button «${label}» among ${all('button', from).map(name).join(' | ')}`);
    found.click();
    await settle();
  };
  const rows = (): HTMLElement[] => all('[data-testid^="permission-row-"]');
  const row = (label: string): HTMLElement => {
    const found = rows().find((r) => clean(r).startsWith(label));
    if (!found) throw new Error(`no permission «${label}» among ${rows().map(clean).join(' | ')}`);
    return found;
  };
  const box = (label: string): HTMLInputElement => row(label).querySelector('input')!;
  return {
    root, http, settle, press, button,
    text: () => clean(root),
    /** What a permission's row says, whether the role has it, and whether that can be changed here. */
    says: (label: string) => ({ text: clean(row(label)), given: box(label).checked, free: !box(label).disabled }),
    tick: async (label: string): Promise<void> => {
      box(label).click();
      await settle();
    },
    /** The permissions on screen, by name. */
    names: () => rows().map((r) => CATALOG.find((p) => clean(r).startsWith(p.labelAr))!.labelAr),
    /** The modules on screen, each with its count. */
    modules: () => all('[data-testid="role-module"] h3').map(clean),
    rail: () => all('[data-testid="role-rail"] button').map(clean),
    pickModule: async (label: string): Promise<void> => {
      all('[data-testid="role-rail"] button, [data-testid="role-module"] h3 button').find((b) => clean(b).startsWith(label))!.click();
      await settle();
    },
    search: async (text: string): Promise<void> => {
      const input = root.querySelector<HTMLInputElement>('[data-testid="permission-search"] input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      await settle();
    },
    lists: () => all('[data-testid="permission-lists"] button').map(clean),
    bar: () => clean(root.querySelector('[data-testid="role-save-bar"]')),
    dialog: window_,
    dialogText: () => clean(window_()),
    /** Presses a button of the window on top. */
    answer: (label: string) => press(label, window_()!),
    lines: (id: string) => all(`[data-testid="${id}"] li`).map(clean),
    sent: (): TestRequest => http.expectOne((r) => r.method === 'PUT'),
    /** Saves what was changed, up to the answer of the server. */
    save: async (): Promise<TestRequest> => {
      await press('حفظ الصلاحيات');
      await press('حفظ الصلاحيات', window_()!);
      return http.expectOne((r) => r.method === 'PUT');
    },
    body: (r: TestRequest): string[] => [...(r.request.body as { permissions: string[] }).permissions].sort(),
    /** The server keeps the new set: the next read answers with it. */
    keep: (next: RoleDetail) => (stored = next),
    /** The next reads of the role fail with this status; 0 answers again. */
    refuseReads: (status: number, body: object = { title: 'x' }): void => {
      [refused, refusal] = [status, body];
    },
    /** Types a new name in its window, not saved. */
    typeName: async (to: string): Promise<void> => {
      await press('تعديل الاسم والوصف');
      const input = window_()!.querySelector('input')!;
      input.value = to;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    },
    windows: () => all('[role="dialog"]').map((w) => clean(w.querySelector('h2'))),
    heading: () => clean(root.querySelector('h1')),
    /** Gives the role a new name in its window, up to the answer of the server. */
    rename: async (to: string): Promise<TestRequest> => {
      await press('تعديل الاسم والوصف');
      const input = window_()!.querySelector('input')!;
      input.value = to;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await press('حفظ الدور', window_()!);
      return http.expectOne((r) => r.method === 'PUT' && r.url === `/api/roles/${role.id}`);
    },
    go: (to: string) => TestBed.inject(Router).navigateByUrl(to),
    url: () => TestBed.inject(Router).url,
  };
}

afterEach(() => {
  TestBed.resetTestingModule();
  window.matchMedia = realMatchMedia;
});

describe('a role\'s permissions: the modules', () => {
  it('stand at the side with their counts, and the page opens on the one the role has most of', async () => {
    const { rail, modules, names } = await open();
    expect(rail()).toEqual(['الموارد البشرية 1 من 2', 'الأدوار والإعدادات 0 من 2', 'المخزون 0 من 3', 'الحسابات 2 من 4']);
    expect(modules()).toEqual(['الحسابات 2 من 4']);
    expect(names()).toEqual(['إدارة الصناديق', 'عرض الصناديق', 'عرض القروض', 'إعدام قرض']);
  });

  it('the list says which module shows beside it, and a search that goes over all of them chooses none', async () => {
    const { root, pickModule, search } = await open();
    const chosen = () => [...root.querySelectorAll('[data-testid="role-rail"] button[aria-pressed="true"]')].map((b) => b.textContent!.trim().replace(/\s+\d.*/, ''));
    expect(chosen()).toEqual(['الحسابات']);
    await pickModule('المخزون');
    expect(chosen()).toEqual(['المخزون']);
    // It opens nothing under itself.
    expect(root.querySelector('[data-testid="role-rail"] [aria-expanded]')).toBeNull();
    await search('عرض');
    expect(chosen()).toEqual([]);
  });
});

describe('a role\'s permissions: what changes', () => {
  it('one that comes with another is given, locked, and names it', async () => {
    const { says, tick, pickModule } = await open();
    expect(says('عرض الصناديق')).toEqual({ text: 'عرض الصناديق تأتي مع «إدارة الصناديق»', given: true, free: false });
    expect(says('إدارة الصناديق')).toEqual({ text: 'إدارة الصناديق', given: true, free: true });
    expect(says('إعدام قرض')).toEqual({ text: 'إعدام قرض حساسة', given: false, free: true });
    // A chain: the last link comes along too.
    await pickModule('المخزون');
    await tick('استلام أكثر من المتبقي');
    for (const brought of ['تسجيل حركة', 'عرض الحركات']) {
      expect(says(brought)).toEqual({ text: `${brought} تأتي مع «استلام أكثر من المتبقي» تُضاف`, given: true, free: false });
    }
  });

  it('changes wait, are counted by their effect, and one press undoes them', async () => {
    const { says, tick, bar, press, rail, http } = await open();
    expect(bar()).toBe('');
    await tick('عرض القروض');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    expect(says('عرض القروض')).toEqual({ text: 'عرض القروض تُضاف', given: true, free: true });
    expect(rail()).toContain('الحسابات 3 من 4');
    // Taking «إدارة الصناديق» away takes what it brought.
    await tick('إدارة الصناديق');
    expect(bar()).toContain('3 تغييرات لم تُحفظ');
    expect(says('عرض الصناديق')).toEqual({ text: 'عرض الصناديق تُزال', given: false, free: true });
    await press('تراجع');
    expect(bar()).toBe('');
    expect(rail()).toContain('الحسابات 2 من 4');
    http.expectNone((r) => r.method === 'PUT');
  });

  it('the bar that saves them stands under what scrolls, and takes no room while nothing waits', async () => {
    const { root, tick, press } = await open();
    const foot = root.querySelector('.ams-frame__foot')!;
    const bar = () => root.querySelector('[data-testid="role-save-bar"]');
    expect(foot.childElementCount).toBe(0);
    await tick('عرض القروض');
    expect(foot.contains(bar())).toBe(true);
    expect(root.querySelector('.ams-frame__body')!.contains(bar())).toBe(false);
    await press('تراجع');
    expect(foot.childElementCount).toBe(0);
  });

  it('one that changes nothing in effect is not counted', async () => {
    // Given twice over: by itself, and with the one that brings it.
    const { tick, bar, says } = await open({ role: { ...FINANCE, permissions: ['Finance.Funds.Manage', 'Finance.Funds.View'], effectivePermissions: ['Finance.Funds.Manage', 'Finance.Funds.View'] } });
    await tick('إدارة الصناديق');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    expect(says('عرض الصناديق')).toEqual({ text: 'عرض الصناديق', given: true, free: true });
    await tick('إدارة الصناديق');
    expect(bar()).toBe('');
  });

  it('says on the page when a change reaches who is signed in', async () => {
    const { tick, bar } = await open();
    await tick('عرض القروض');
    expect(bar()).toContain('من هو داخل النظام الآن تصله الصلاحية المضافة خلال ربع ساعة، وتزول عنه المحذوفة خلال دقيقة.');
  });
});

describe('a role\'s permissions: finding and giving many', () => {
  it('another module is shown alone when it is pressed', async () => {
    const { pickModule, modules, names } = await open();
    await pickModule('الموارد البشرية');
    expect(modules()).toEqual(['الموارد البشرية 1 من 2']);
    expect(names()).toEqual(['تعديل موظف', 'عرض الموظفين']);
  });

  it('the search works across the modules, whatever the spelling, and a pressed module ends it', async () => {
    const { search, modules, names, text, pickModule } = await open();
    await search('عرض ال');
    expect(modules()).toEqual(['الموارد البشرية 1 من 2', 'الأدوار والإعدادات 0 من 2', 'المخزون 0 من 3', 'الحسابات 2 من 4']);
    expect(names()).toEqual(['عرض الموظفين', 'عرض الأدوار', 'عرض الحركات', 'عرض الصناديق', 'عرض القروض']);
    await search('ادارة');
    expect(names()).toEqual(['إدارة الصناديق']);
    await search('زززز');
    expect(text()).toContain('لا صلاحية هنا. غيّر البحث أو القائمة.');
    await pickModule('المخزون');
    expect(names()).toEqual(['استلام أكثر من المتبقي', 'تسجيل حركة', 'عرض الحركات']);
  });

  it('two lists show only what is given and only what changed', async () => {
    const { lists, press, names, tick } = await open();
    expect(lists()).toEqual(['الكل', 'الممنوحة 3', 'المعدّلة الآن 0']);
    await tick('إدارة الصناديق');
    await tick('عرض القروض');
    expect(lists()).toEqual(['الكل', 'الممنوحة 2', 'المعدّلة الآن 3']);
    await press('الممنوحة 2');
    expect(names()).toEqual(['عرض الموظفين', 'عرض القروض']);
    await press('المعدّلة الآن 3');
    expect(names()).toEqual(['إدارة الصناديق', 'عرض الصناديق', 'عرض القروض']);
  });

  it('a whole module is given at once, then removed at once', async () => {
    const { press, rail, bar } = await open();
    await press('منح الكل في الحسابات');
    expect(rail()).toContain('الحسابات 4 من 4');
    expect(bar()).toContain('تغييران لم يُحفظا');
    await press('إلغاء الكل في الحسابات');
    expect(rail()).toContain('الحسابات 0 من 4');
    expect(rail()).toContain('الموارد البشرية 1 من 2');
    expect(bar()).toContain('تغييران لم يُحفظا');
  });

  it('while a search narrows a module, only what is on screen is given', async () => {
    const { search, press, rail, button } = await open();
    await search('القروض');
    await press('منح الكل في الحسابات');
    expect(rail()).toContain('الحسابات 3 من 4');
    // «عرض الصناديق» comes with one that is out of sight: nothing here can be taken away, so nothing is offered.
    await search('عرض الصناديق');
    expect(button('إلغاء الكل في الحسابات')).toBeUndefined();
    expect(button('منح الكل في الحسابات')).toBeUndefined();
  });

  it('on a phone the modules stand one under the other, and open and close', async () => {
    const { rail, modules, names, pickModule, search } = await open({ phone: true });
    expect(rail()).toEqual([]);
    expect(modules()).toEqual(['الموارد البشرية 1 من 2', 'الأدوار والإعدادات 0 من 2', 'المخزون 0 من 3', 'الحسابات 2 من 4']);
    expect(names()).toEqual(['إدارة الصناديق', 'عرض الصناديق', 'عرض القروض', 'إعدام قرض']);
    await pickModule('الموارد البشرية');
    expect(names()).toHaveLength(6);
    await pickModule('الحسابات');
    expect(names()).toEqual(['تعديل موظف', 'عرض الموظفين']);
    // What a search finds is never behind a closed module.
    await search('القروض');
    expect(modules()).toEqual(['الحسابات 2 من 4']);
    expect(names()).toEqual(['عرض القروض']);
  });
});

describe('a role\'s permissions: saving', () => {
  const LOANS: RoleDetail = {
    ...FINANCE, matchesDefault: false,
    permissions: ['Finance.Funds.Manage', 'Finance.Loans.View', 'HR.Employees.View'],
    effectivePermissions: ['Finance.Funds.Manage', 'Finance.Funds.View', 'Finance.Loans.View', 'HR.Employees.View'],
  };

  it('first lists the real effect and how many people it reaches, then sends the whole set', async () => {
    const { tick, press, dialogText, lines, answer, sent, body, settle, keep, bar, text, lists } = await open();
    await tick('إعدام قرض');
    await press('حفظ الصلاحيات');
    expect(dialogText()).toContain('حفظ صلاحيات «مدير مالي»');
    expect(dialogText()).toContain('يسري على 3 أعضاء في الدور.');
    expect(dialogText()).toContain('تُضاف (2)');
    expect(dialogText()).not.toContain('تُزال (');
    // What the chosen one brings is listed with it.
    expect(lines('role-save-added')).toEqual(['عرض القروض', 'إعدام قرض حساسة']);
    await answer('حفظ الصلاحيات');
    const request = sent();
    expect(request.request.url).toBe('/api/roles/r-fin/permissions');
    expect(body(request)).toEqual(['Finance.Funds.Manage', 'Finance.Loans.WriteOff', 'HR.Employees.View']);
    keep({ ...LOANS, permissions: ['Finance.Funds.Manage', 'Finance.Loans.WriteOff', 'HR.Employees.View'], effectivePermissions: [...LOANS.effectivePermissions, 'Finance.Loans.WriteOff'] });
    request.flush(null);
    await settle();
    expect(bar()).toBe('');
    expect(lists()).toContain('الممنوحة 5');
    expect(text()).toContain('5 صلاحيات');
    expect(text()).toContain('معدّل');
  });

  it.each([
    ['red when something is removed', 'إدارة الصناديق', true],
    ['not red when it only adds', 'عرض القروض', false],
  ])('its button is %s', async (_, name, red) => {
    const { tick, press, dialog, lines, button } = await open();
    await tick(name);
    await press('حفظ الصلاحيات');
    expect(button('حفظ الصلاحيات', dialog()!)!.classList.contains('ams-btn--danger')).toBe(red);
    expect(lines('role-save-removed')).toEqual(red ? ['إدارة الصناديق', 'عرض الصناديق'] : []);
  });

  it.each([
    [0, 'لا أعضاء في الدور الآن.'],
    [1, 'يسري على عضو واحد في الدور.'],
    [2, 'يسري على عضوين في الدور.'],
    [11, 'يسري على 11 عضوًا في الدور.'],
  ])('with %i members it says so', async (n, sentence) => {
    const { tick, press, dialogText } = await open({ members: Array.from({ length: n }, (_, i) => member(`e${i}`)) });
    await tick('عرض القروض');
    await press('حفظ الصلاحيات');
    expect(dialogText()).toContain(sentence);
  });

  it('a refusal shows its reason, and nothing that was changed is lost', async () => {
    const { tick, press, answer, sent, settle, dialogText, bar } = await open();
    await tick('إدارة الصناديق');
    await press('حفظ الصلاحيات');
    await answer('حفظ الصلاحيات');
    sent().flush({ title: 'Role.SomethingNew', status: 409, detail: 'سبب الرفض كما كتبه الخادم.' }, { status: 409, statusText: 'x' });
    await settle();
    expect(dialogText()).toContain('سبب الرفض كما كتبه الخادم.');
    await answer('رجوع');
    expect(bar()).toContain('تغييران لم يُحفظا');
  });

  it('a save with no answer may be done: it says so, reads the role again, and keeps what still waits', async () => {
    const { tick, press, answer, sent, settle, dialogText, bar, keep, text } = await open();
    await tick('عرض القروض');
    await press('حفظ الصلاحيات');
    await answer('حفظ الصلاحيات');
    sent().error(new ProgressEvent('error'));
    await settle();
    expect(dialogText()).toContain('انقطع الاتصال قبل وصول الرد، وقد يكون حفظ الصلاحيات تم.');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    // This time it was saved: the role is read as it is now, and nothing waits any more.
    await answer('حفظ الصلاحيات');
    keep(LOANS);
    sent().flush(null, { status: 504, statusText: 'x' });
    await settle();
    expect(dialogText()).toContain('وقد يكون حفظ الصلاحيات تم.');
    expect(bar()).toBe('');
    expect(text()).toContain('زادت صلاحية واحدة');
  });

  it('a save says at once whether the role is still as defined, also when it can not be read again', async () => {
    const { tick, press, answer, sent, settle, refuseReads, root, text } = await open();
    const head = (): string => root.querySelector('.ams-top')!.textContent!;
    refuseReads(500);
    const save = async (): Promise<void> => {
      await press('حفظ الصلاحيات');
      await answer('حفظ الصلاحيات');
      sent().flush(null);
      await settle();
    };
    await tick('عرض القروض');
    await save();
    expect(head()).toContain('معدّل');
    expect(text()).toContain('لا يطابق تعريفه الافتراضي: زادت صلاحية واحدة.');
    await tick('عرض القروض');
    await save();
    expect(head()).toContain('افتراضي');
    expect(text()).not.toContain('لا يطابق تعريفه الافتراضي');
  });

  it('the Admin role keeps the permission that manages permissions, also when its whole module is removed', async () => {
    const every = CATALOG.map((p) => p.permission);
    const { says, press, pickModule } = await open({ role: { ...FINANCE, id: 'r-admin', name: 'Admin', nameAr: 'مدير النظام', isSystemRole: true, area: 'System', permissions: every, effectivePermissions: every } });
    await pickModule('الأدوار والإعدادات');
    expect(says('إسناد الصلاحيات لدور')).toEqual({ text: 'إسناد الصلاحيات لدور لا يفقدها دور «مدير النظام» حساسة', given: true, free: false });
    // Only what it brings is left with it, so there is nothing to remove here.
    expect(says('عرض الأدوار').free).toBe(false);
    await pickModule('الحسابات');
    await press('إلغاء الكل في الحسابات');
    await pickModule('الأدوار والإعدادات');
    expect(says('إسناد الصلاحيات لدور').given).toBe(true);
  });
});

describe('a role\'s permissions: a role that someone else changed meanwhile', () => {
  const STALE = 'تغيّر هذا الدور بعد أن فتحته، فلم يُحفظ شيء. راجعه كما هو الآن ثم أعد المحاولة.';
  /** Someone else gave «تعديل موظف» after the page was opened. */
  const THEIRS: RoleDetail = {
    ...FINANCE, version: 'theirs', matchesDefault: false,
    permissions: [...FINANCE.permissions, 'HR.Employees.Update'],
    effectivePermissions: [...FINANCE.effectivePermissions, 'HR.Employees.Update'],
  };

  it('a refused save says so in the server\'s words, and the changes stand on the role as it is now', async () => {
    const { tick, save, keep, settle, dialogText, lines, answer, says, pickModule, bar } = await open();
    await tick('عرض القروض');
    await tick('إدارة الصناديق');
    const refused = await save();
    keep(THEIRS);
    refused.flush({ title: 'Role.Stale', status: 409, detail: STALE }, { status: 409, statusText: 'x' });
    await settle();
    expect(dialogText()).toContain(STALE);
    // Only what was changed here: what the other person gave is neither added nor taken away.
    expect(lines('role-save-added')).toEqual(['عرض القروض']);
    expect(lines('role-save-removed')).toEqual(['إدارة الصناديق', 'عرض الصناديق']);
    await answer('رجوع');
    expect(bar()).toContain('3 تغييرات لم تُحفظ');
    expect(says('عرض القروض').given).toBe(true);
    expect(says('إدارة الصناديق').given).toBe(false);
    await pickModule('الموارد البشرية');
    expect(says('تعديل موظف')).toEqual({ text: 'تعديل موظف', given: true, free: true });
  });

  it('saving again names the role as it is now, and gives what the other person gave too', async () => {
    const { tick, save, keep, settle, answer, sent, body, bar, dialog } = await open();
    await tick('عرض القروض');
    const refused = await save();
    keep(THEIRS);
    refused.flush({ title: 'Role.Stale', status: 409, detail: STALE }, { status: 409, statusText: 'x' });
    await settle();
    await answer('حفظ الصلاحيات');
    const again = sent();
    expect(again.request.headers.get('If-Match')).toBe('"theirs"');
    expect(body(again)).toEqual(['Finance.Funds.Manage', 'Finance.Loans.View', 'HR.Employees.Update', 'HR.Employees.View']);
    again.flush(null, { headers: { ETag: '"both"' } });
    await settle();
    expect(bar()).toBe('');
    expect(dialog()).toBeNull();
  });

  it('what the other person gave may be more than who saves holds: saving again says why, and is not sent', async () => {
    const { tick, save, keep, settle, answer, dialogText, http } = await open({ held: [...EDITOR, 'Finance.Funds.Manage', 'Finance.Loans.View', 'HR.Employees.View'] });
    await tick('عرض القروض');
    const refused = await save();
    keep(THEIRS);
    refused.flush({ title: 'Role.Stale', status: 409, detail: STALE }, { status: 409, statusText: 'x' });
    await settle();
    await answer('حفظ الصلاحيات');
    http.expectNone((r) => r.method === 'PUT');
    expect(dialogText()).toContain('لا يمكنك حفظ هذا الدور: فيه صلاحيات لا تملكها أنت.');
  });

  it('each save names the state it was made on, and the next one the state the last one made', async () => {
    const { tick, save, settle, refuseReads } = await open();
    await tick('عرض القروض');
    const first = await save();
    expect(first.request.headers.get('If-Match')).toBe('"0"');
    // Only the answer of the save says the new version: the read after it fails.
    refuseReads(500);
    first.flush(null, { headers: { ETag: 'W/"7f1c-b"' } });
    await settle();
    await tick('إعدام قرض');
    expect((await save()).request.headers.get('If-Match')).toBe('"7f1c-b"');
  });
});

describe('a role\'s permissions: leaving with changes', () => {
  it('asks first; staying keeps them and leaving goes on', async () => {
    const { tick, go, settle, dialogText, answer, url, bar } = await open();
    await tick('عرض القروض');
    const stays = go('/employees');
    await settle();
    expect(dialogText()).toContain('تغييرات لم تُحفظ');
    await answer('متابعة التعديل');
    expect(await stays).toBe(false);
    expect(url()).toBe('/roles/r-fin');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    const leaves = go('/roles');
    await settle();
    await answer('تجاهل التغييرات');
    expect(await leaves).toBe(true);
    expect(url()).toBe('/roles');
  });

  it('a name typed in its window is asked about too, and once for both', async () => {
    const { tick, typeName, go, settle, windows, answer, url } = await open();
    await typeName('مدير الحسابات');
    const stays = go('/roles');
    await settle();
    expect(windows()).toEqual(['تعديل الاسم والوصف', 'تغييرات لم تُحفظ']);
    await answer('متابعة التعديل');
    expect(await stays).toBe(false);
    expect(windows()).toEqual(['تعديل الاسم والوصف']);
    await tick('عرض القروض');
    const leaves = go('/roles');
    await settle();
    await answer('تجاهل التغييرات');
    expect(await leaves).toBe(true);
    expect(url()).toBe('/roles');
  });

  it('while the name is being saved nobody leaves', async () => {
    const { go, settle, rename, url } = await open();
    const renamed = await rename('مدير الحسابات');
    expect(await go('/roles')).toBe(false);
    renamed.flush(null);
    await settle();
    expect(url()).toBe('/roles/r-fin');
    expect(await go('/roles')).toBe(true);
  });

  it('a name window with nothing typed keeps nobody', async () => {
    const { press, go } = await open();
    await press('تعديل الاسم والوصف');
    expect(await go('/roles')).toBe(true);
  });

  it('closing the tab asks too, and nothing asks when nothing changed', async () => {
    const closing = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const { tick, press, go } = await open();
    expect(closing()).toBe(false);
    await tick('عرض القروض');
    expect(closing()).toBe(true);
    await press('تراجع');
    expect(closing()).toBe(false);
    expect(await go('/roles')).toBe(true);
  });

  it('a role deleted with changes on its page goes to the list without a question', async () => {
    const { tick, press, answer, http, settle, url, dialog } = await open({ held: [...ADMIN, 'Identity.Roles.Delete'], members: [], role: { ...FINANCE, area: null, isDefault: false, matchesDefault: null, defaultPermissions: null } });
    await tick('عرض القروض');
    await press('حذف الدور');
    await answer('حذف الدور');
    http.expectOne((r) => r.method === 'DELETE').flush(null);
    await settle();
    expect(url()).toBe('/roles');
    expect(dialog()).toBeNull();
  });
});

describe('a role\'s permissions: the name saved while changes wait', () => {
  const RENAMED: RoleDetail = { ...FINANCE, nameAr: 'مدير الحسابات' };

  it('keeps the changes, still asks before leaving, and saves them after it', async () => {
    const { tick, bar, says, rename, keep, settle, heading, go, dialogText, answer, press, sent, body, url } = await open();
    await tick('عرض القروض');
    const renamed = await rename('مدير الحسابات');
    keep(RENAMED);
    renamed.flush(null);
    await settle();
    expect(heading()).toBe('مدير الحسابات');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    expect(says('عرض القروض')).toEqual({ text: 'عرض القروض تُضاف', given: true, free: true });

    const stays = go('/roles');
    await settle();
    expect(dialogText()).toContain('تغييرات لم تُحفظ');
    await answer('متابعة التعديل');
    expect(await stays).toBe(false);
    expect(url()).toBe('/roles/r-fin');

    await press('حفظ الصلاحيات');
    expect(dialogText()).toContain('حفظ صلاحيات «مدير الحسابات»');
    await answer('حفظ الصلاحيات');
    expect(body(sent())).toEqual(['Finance.Funds.Manage', 'Finance.Loans.View', 'HR.Employees.View']);
  });

  it('a read that lands under the name window keeps what is typed there, and brings the new words where nothing was', async () => {
    const { typeName, keep, settle, dialog, answer, press } = await open();
    const name = (): string => dialog()!.querySelector('input')!.value;
    const readAgain = async (next: RoleDetail): Promise<void> => {
      keep(next);
      TestBed.inject(RoleWrites).made({ roleId: 'r-fin' });
      await settle();
    };
    await typeName('اسم أكتبه');
    await readAgain({ ...RENAMED, description: 'وصف جديد' });
    expect(name()).toBe('اسم أكتبه');
    await answer('إلغاء');
    await answer('تجاهل');
    await press('تعديل الاسم والوصف');
    expect(name()).toBe('مدير الحسابات');
    await readAgain({ ...RENAMED, nameAr: 'مدير المالية' });
    expect(name()).toBe('مدير المالية');
  });

  it('when the role can not be read again the page says why, in the words of the server', async () => {
    const { rename, refuseReads, settle, text } = await open();
    const renamed = await rename('مدير الحسابات');
    refuseReads(503, { title: 'Hr.Busy', status: 503, detail: 'الخادم مشغول الآن.' });
    renamed.flush(null);
    await settle();
    expect(text()).toContain('الخادم مشغول الآن.');
    expect(text()).not.toContain('تعذّر تحميل بيانات الدور.');
  });

  it('keeps them also when the role can not be read again, and they can still be saved', async () => {
    const { tick, bar, rename, keep, refuseReads, settle, text, go, dialogText, answer, press, sent, heading } = await open();
    await tick('عرض القروض');
    const renamed = await rename('مدير الحسابات');
    keep(RENAMED);
    refuseReads(500);
    renamed.flush(null);
    await settle();
    expect(text()).toContain('تعذّر تحميل بيانات الدور.');
    expect(bar()).toContain('تغيير واحد لم يُحفظ');
    const stays = go('/roles');
    await settle();
    await answer('متابعة التعديل');
    expect(await stays).toBe(false);

    await press('حفظ الصلاحيات');
    await answer('حفظ الصلاحيات');
    refuseReads(0);
    keep({ ...RENAMED, permissions: [...FINANCE.permissions, 'Finance.Loans.View'], effectivePermissions: [...FINANCE.effectivePermissions, 'Finance.Loans.View'] });
    sent().flush(null);
    await settle();
    expect(dialogText()).toBe('');
    expect(bar()).toBe('');
    expect(heading()).toBe('مدير الحسابات');
    expect(text()).not.toContain('تعذّر تحميل بيانات الدور.');
  });

  it('a role that is gone by then says so, and nothing holds the page', async () => {
    const { tick, rename, refuseReads, settle, text, go } = await open();
    await tick('عرض القروض');
    const renamed = await rename('مدير الحسابات');
    refuseReads(404);
    renamed.flush(null);
    await settle();
    expect(text()).toContain('هذا الدور غير موجود.');
    expect(await go('/roles')).toBe(true);
  });
});

describe('a role\'s permissions: who may do what', () => {
  it('who only reads sees the same page without editing', async () => {
    const { rail, says, button, text, names } = await open({ held: READER });
    expect(text()).toContain('للعرض فقط. تعديل الأدوار لمدير النظام.');
    expect(rail()).toHaveLength(4);
    expect(names().map((n) => says(n).free)).toEqual([false, false, false, false]);
    expect(says('عرض الصناديق').text).toContain('تأتي مع «إدارة الصناديق»');
    expect(says('عرض القروض').text).toBe('عرض القروض');
    expect(button('منح الكل في الحسابات')).toBeUndefined();
  });

  it('who may not give permissions gives only what they hold, and gives nothing to a role of their own', async () => {
    const held = [...EDITOR, 'Finance.Funds.Manage', 'Finance.Funds.View', 'Finance.Loans.View', 'HR.Employees.View'];
    const other = await open({ held });
    expect(other.says('عرض القروض').free).toBe(true);
    expect(other.says('إعدام قرض')).toEqual({ text: 'إعدام قرض لا تملك هذه الصلاحية بنفسك، ولا تملك صلاحية إسناد الصلاحيات. حساسة', given: false, free: false });
    await other.press('منح الكل في الحسابات');
    expect(other.bar()).toContain('تغيير واحد لم يُحفظ');
    TestBed.resetTestingModule();

    const own = await open({ held, members: [member('me')] });
    expect(own.says('عرض القروض')).toEqual({ text: 'عرض القروض لا يمكنك إضافة صلاحية إلى دور تنتمي إليه دون امتلاك صلاحية إسناد الصلاحيات.', given: false, free: false });
    // Taking away is theirs, and so is changing their mind.
    await own.tick('إدارة الصناديق');
    await own.tick('إدارة الصناديق');
    expect(own.bar()).toBe('');
  });

  it('a role with a permission the editor lacks is not sent to be refused: the page says why', async () => {
    const { tick, bar, press, dialog } = await open({ held: [...EDITOR, 'Finance.Loans.View'] });
    await tick('عرض القروض');
    expect(bar()).toContain('لا يمكنك حفظ هذا الدور: فيه صلاحيات لا تملكها أنت.');
    await press('حفظ الصلاحيات');
    expect(dialog()).toBeNull();
  });
});
