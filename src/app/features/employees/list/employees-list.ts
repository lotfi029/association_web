import { NgComponentOutlet } from '@angular/common';
import { Component, computed, effect, inject, linkedSignal, signal, Type, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import { PagingQuery } from '@core/paging/paging-query';
import { HrPermissions, IdentityPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { ExceptionWrites } from '@data/hr/exception-writes';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import type { FacetGroup, FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsField } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { FocusReturn } from '@ui/overlay/focus-return';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { countAr } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import { EmployeeCreateForm } from '../create/employee-create-form';
import { employeeNeeds, isLocked, type EmployeeNeed } from '../employee-needs';
import { EmployeeUnlock } from '../employee-unlock';
import { EmployeeRecord } from '../record/employee-record';
import { type EmployeeStart, employeeStartParam } from './employee-start';
import {
  DepartmentSummary,
  EMPLOYEES_DEFAULT_PAGE_SIZE,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeListItem,
  EmployeeListPage,
  EmploymentStatus,
} from '../models/employee.model';

/** Route data of this page: the lazy notice of the exceptions that end soon (app-root supplies it - a feature may not import
 * another). */
export interface EmployeesListRouteData {
  readonly expiring: () => Promise<Type<unknown>>;
}

/** The two filters of «تصفية»; empty = no filter. `access` is the wire's `hasSystemAccess`. */
interface Filters {
  readonly status: EmploymentStatus | '';
  readonly access: 'true' | 'false' | '';
}
const NO_FILTERS: Filters = { status: '', access: '' };

const GROUPS: readonly FacetGroup[] = [
  { key: 'status', label: 'الحالة', options: EMPLOYMENT_STATUSES.map((value) => ({ value, label: EMPLOYMENT_STATUS_LABELS_AR[value] })) },
  {
    key: 'access',
    label: 'الدخول',
    options: [
      { value: 'true', label: 'لديه دخول' },
      { value: 'false', label: 'بلا دخول' },
    ],
  },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'who', label: 'الموظف', stackRole: 'main' },
  { key: 'department', label: 'القسم', drops: 2 },
  { key: 'roles', label: 'الأدوار', drops: 1, asks: 144 },
  { key: 'access', label: 'الدخول' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'need', label: 'المطلوب الآن', stackRole: 'action' },
];

const STATUS_TONES: Record<EmploymentStatus, PillVariant> = { Active: 'success', Inactive: 'info', Suspended: 'warning', Terminated: 'archived' };

/**
 * «الموظفون» (association_docs#173): three counts that filter, the departments with their people, a search and «تصفية», then
 * the employees in a table with their roles, sign-in, status and what each needs now (cards on a phone). A row opens the person
 * in the side window (`?open=<id>`), whose full-page icon opens `/employees/:id`. The roles show only to who may read a
 * person's roles: the API sends them to nobody else.
 */
@Component({
  selector: 'app-employees-list-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCellTemplateDirective,
    AmsDialog,
    AmsFacetChips,
    AmsField,
    AmsListFrame,
    AmsPageFrame,
    AmsPager,
    AmsPill,
    AmsQuickCreate,
    AmsStatCard,
    AmsTable,
    EmployeeCreateForm,
    EmployeeRecord,
    NgComponentOutlet,
  ],
  providers: [EmployeeUnlock],
  templateUrl: './employees-list.html',
  styleUrl: './employees-list.scss',
})
export class EmployeesListPage {
  private readonly permissions = inject(PermissionService);
  /** The open person, in the address (`?open=<id>`), so the link can be sent. */
  protected readonly opened = drawerParam();

  protected readonly canCreate = computed(() => this.permissions.has(HrPermissions.Employees.Create));
  private readonly canReadRoles = computed(
    () => this.permissions.has(HrPermissions.Employees.AssignRoles) || this.permissions.has(IdentityPermissions.Roles.View),
  );
  protected readonly columns = computed(() => COLUMNS.filter((c) => c.key !== 'roles' || this.canReadRoles()));

  protected readonly showCreateForm = signal(false);
  protected readonly createDetailed = signal(false);
  protected readonly empForm = viewChild(EmployeeCreateForm);

  // ---- what narrows the list; any change goes back to page 1 ----
  protected readonly searchText = signal('');
  /** The search as sent: once the typing stops. */
  private readonly search = signal('');
  protected readonly department = signal('');
  protected readonly filters = signal<Filters>(NO_FILTERS);
  protected readonly filtersChosen = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly narrowed = computed(() => !!this.search() || !!this.department() || this.filtersChosen() > 0);

  protected readonly paging = new PagingQuery(() => [this.search(), this.department(), this.filters()], {
    defaultSize: EMPLOYEES_DEFAULT_PAGE_SIZE,
    fit: true,
    total: (): number => this.totalCount(),
  });

  protected readonly employees = safeHttpResource<EmployeeListPage>(() => {
    if (!this.paging.sizeReady()) return undefined; // read once, with as many rows as the window holds
    const { status, access } = this.filters();
    return {
      url: '/api/employees',
      params: {
        ...this.paging.params(),
        ...(this.search() ? { searchText: this.search() } : {}),
        ...(this.department() ? { departmentId: this.department() } : {}),
        ...(status ? { status } : {}),
        ...(access ? { hasSystemAccess: access } : {}),
      },
    };
  });
  /** The rows on screen stay while the next ones load. */
  private readonly page = linkedSignal<EmployeeListPage | undefined, EmployeeListPage | undefined>({
    source: () => this.employees.value(),
    computation: (next, before) => next ?? before?.value,
  });
  protected readonly items = computed(() => this.page()?.items ?? []);
  protected readonly totalCount = computed(() => this.page()?.totalCount ?? 0);
  protected readonly noticeDays = computed(() => this.page()?.exceptionNoticeDays ?? null);

  // ---- the counts: a page-of-one read each (only the total is used), over everyone the user may see ----
  private readonly everyone = this.countOf({});
  private readonly tiles = [
    { label: 'على رأس العمل', caption: 'حالتهم «نشط»', filters: { status: 'Active', access: '' } },
    { label: 'لديهم دخول للنظام', caption: 'يسجّلون الدخول الآن', filters: { status: '', access: 'true' } },
    { label: 'موقوفون', caption: 'بلا دخول حتى تعود الحالة', filters: { status: 'Suspended', access: '' } },
  ].map((t) => ({ ...t, filters: t.filters as Filters, count: this.countOf(t.filters as Filters) }));

  protected readonly figures = computed(() =>
    this.tiles.map((t) => ({
      label: t.label,
      caption: t.caption,
      filters: t.filters,
      value: t.count.value()?.totalCount ?? null,
      on: t.filters.status === this.filters().status && t.filters.access === this.filters().access,
    })),
  );
  protected readonly total = computed(() => {
    const n = this.everyone.value()?.totalCount;
    return n === undefined ? '—' : countAr(n, 'موظف واحد', 'موظفان', 'موظفين', 'موظفًا');
  });

  private readonly departments = safeHttpResource<readonly DepartmentSummary[]>(() => ({ url: '/api/departments/lookup' }));
  /** «كل الأقسام», then the departments whose people the user may see (the others come with no count). */
  protected readonly departmentLists = computed<readonly ReadyList[]>(() => [
    { key: '', label: 'كل الأقسام', count: this.everyone.value()?.totalCount ?? null, on: !this.department() },
    ...(this.departments.value() ?? [])
      .filter((d) => typeof d.employeeCount === 'number')
      .map((d) => ({ key: d.id, label: d.nameAr, count: d.employeeCount, on: d.id === this.department() })),
  ]);

  // ---- «تصفية»: the choices wait in the window until «تطبيق» ----
  protected readonly filtersOpen = signal(false);
  protected readonly draft = signal<Filters>(NO_FILTERS);
  protected readonly groups = GROUPS;
  protected readonly chips = computed<FacetSelection>(() =>
    Object.fromEntries(Object.entries(this.filters()).flatMap(([key, value]) => (value ? [[key, [value as string]]] : []))),
  );

  /** The notice of the exceptions that end soon: brought, and so read, only for who may manage them. */
  protected readonly expiring = signal<Type<unknown> | null>(null);

  constructor() {
    const { expiring } = inject(ActivatedRoute).snapshot.data as Partial<EmployeesListRouteData>;
    if (this.permissions.has(HrPermissions.Employees.AssignPermissions)) void expiring?.().then((c) => this.expiring.set(c));

    toObservable(this.searchText)
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((text) => this.search.set(text.trim()));

    // The end of an exception stands in its row.
    inject(ExceptionWrites).onEach(() => this.employees.reload());

    effect(() => {
      const [id, asked] = [this.opened.id(), this.asked.start()];
      if (!asked) return;
      if (id) untracked(() => this.startAt.set({ id, ...asked }));
      this.asked.taken();
    });

    openOnNewParam(() => this.canCreate(), () => true, () => this.showCreateForm.set(true));
  }

  private countOf(filters: Partial<Filters>) {
    return safeHttpResource<EmployeeListPage>(() => ({
      url: '/api/employees',
      params: { page: 0, pageSize: 1, ...(filters.status ? { status: filters.status } : {}), ...(filters.access ? { hasSystemAccess: filters.access } : {}) },
    }));
  }

  protected reload(): void {
    this.employees.reload();
    this.departments.reload();
    for (const count of [this.everyone, ...this.tiles.map((t) => t.count)]) count.reload();
  }

  /** The person whose window opens past «الملف»: just added, at «الدخول والأدوار» to go on with the sign-in, picked in the
   * notice, at «الصلاحيات الخاصة», or opened by the button of what they need, here or in a notification. */
  private readonly startAt = signal<(EmployeeStart & { readonly id: string }) | null>(null);
  private readonly asked = employeeStartParam();
  protected readonly start = computed(() => this.asked.start() ?? (this.startAt()?.id === this.opened.id() ? this.startAt() : null));

  // ---- «المطلوب الآن»: the first need of each row, with its button ----
  protected readonly unlocking = inject(EmployeeUnlock);
  private readonly focusReturn = inject(FocusReturn);
  private readonly needs = computed(
    () =>
      new Map(
        this.items().map((e) => [e.id, employeeNeeds(e, this.permissions)[0]]),
      ),
  );
  protected needOf(e: EmployeeListItem): EmployeeNeed | undefined {
    return this.needs().get(e.id);
  }
  /** The accounts of these rows that are still locked after a try, each with the server's reason. */
  protected readonly refused = computed(() =>
    this.items().flatMap((e) => {
      const why = this.needOf(e)?.kind === 'locked' ? this.unlocking.refusalFor(e.id) : null;
      return why ? [{ id: e.id, name: e.fullNameAr, why }] : [];
    }),
  );

  protected act(e: EmployeeListItem, need: EmployeeNeed): void {
    if (need.kind === 'locked') void this.unlock(e);
    else if (need.kind === 'exception') this.openExceptions(e.id);
    else if (need.kind === 'noRole') {
      this.startAt.set({ id: e.id, tab: 'access', step: 'role' });
      this.opened.open(e.id);
    }
  }

  private async unlock(e: EmployeeListItem): Promise<void> {
    if (!(await this.unlocking.unlock(e.id, `فُك قفل حساب ${e.fullNameAr}.`))) return; // `refused` says why
    // The pressed button goes with the new rows, so its row takes the focus.
    this.focusReturn.closed(e.id);
    this.employees.reload();
  }

  protected onEmployeeCreated(id: string): void {
    this.showCreateForm.set(false);
    this.reload();
    this.startAt.set({ id, tab: 'access' });
    this.opened.open(id);
  }

  protected readonly openExceptions = (id: string): void => {
    this.startAt.set({ id, tab: 'exceptions' });
    this.opened.open(id);
  };

  private readonly record = viewChild(EmployeeRecord);
  /** The route's `leaveGuard` asks here, through the hub. */
  mayLeave(): boolean | Promise<boolean> {
    return this.record()?.mayLeave() ?? true;
  }

  protected closePerson(): void {
    this.startAt.set(null);
    this.opened.close();
  }

  protected openFilters(): void {
    this.draft.set(this.filters());
    this.filtersOpen.set(true);
  }

  protected setDraft(key: string, value: string | null): void {
    this.draft.update((d) => ({ ...d, [key]: value ?? '' }));
  }

  protected applyFilters(): void {
    this.filters.set(this.draft());
    this.filtersOpen.set(false);
  }

  protected onChips(selection: FacetSelection): void {
    this.filters.set({ status: (selection['status']?.[0] ?? '') as Filters['status'], access: (selection['access']?.[0] ?? '') as Filters['access'] });
  }

  protected showAll(): void {
    this.searchText.set('');
    this.search.set('');
    this.department.set('');
    this.filters.set(NO_FILTERS);
  }

  /** A count that is on gives the whole list back. */
  protected pickFigure(figure: { readonly on: boolean; readonly filters: Filters }): void {
    this.filters.set(figure.on ? NO_FILTERS : figure.filters);
  }

  protected readonly rowId = (e: EmployeeListItem): string => e.id;
  protected readonly cellText = (e: EmployeeListItem, key: string): string => {
    switch (key) {
      case 'department':
        return e.departmentNameAr;
      case 'roles':
        return e.roleNamesAr?.join('، ') || '—';
      case 'access':
        if (isLocked(e)) return 'مقفل';
        return e.hasSystemAccess ? 'لديه دخول' : 'بلا دخول';
      case 'status':
        return EMPLOYMENT_STATUS_LABELS_AR[e.employmentStatus as EmploymentStatus] ?? '—';
      default:
        return '';
    }
  };

  protected statusTone(e: EmployeeListItem): PillVariant {
    return STATUS_TONES[e.employmentStatus as EmploymentStatus] ?? 'neutral';
  }

  protected accessTone(e: EmployeeListItem): PillVariant {
    if (isLocked(e)) return 'danger';
    return e.hasSystemAccess ? 'success' : 'neutral';
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join(' ');
  }
}
