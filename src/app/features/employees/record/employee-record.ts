import { HttpErrorResponse } from '@angular/common/http';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, linkedSignal, output, signal, Type, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '@core/auth/auth.service';
import { HrPermissions, IdentityPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { formatDateOnly } from '@core/date/date';
import { ExceptionWrites } from '@data/hr/exception-writes';
import { ToastBus } from '@util/toast-bus';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer, type DrawerChip, type DrawerTab } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { EmployeeApiService } from '../services/employee-api.service';
import {
  EMPLOYMENT_STATUS_LABELS_AR,
  EmployeeDetail,
  EmployeeRoleAssignment,
  EmploymentStatus,
  NEXT_STATUSES,
} from '../models/employee.model';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { employeeNeeds } from '../employee-needs';
import { EmployeeUnlock } from '../employee-unlock';
import { EmployeeRoleRemoval } from './employee-role-removal';
import { givableRoles } from './givable-roles';
import { EmployeeGrantStep } from './steps/employee-grant-step';
import { EmployeeInfoStep } from './steps/employee-info-step';
import { EmployeeNumbersStep } from './steps/employee-numbers-step';
import { EmployeeResetStep } from './steps/employee-reset-step';
import { EmployeeRoleStep } from './steps/employee-role-step';
import { EmployeeStatusStep } from './steps/employee-status-step';
import { EmployeeStep } from './steps/employee-step';

/** Route data of the pages that open a person: the lazy «الصلاحيات الخاصة» screen (app-root supplies it - a feature may not
 * import another). */
export interface EmployeeRecordRouteData {
  readonly overrides: () => Promise<Type<unknown>>;
  /** «كل ما يستطيع فعله», which opens from that tab and from «الدخول والأدوار». */
  readonly everything: () => Promise<Type<unknown>>;
  /** The line that says how much the person can do and opens it, for «الدخول والأدوار»; the other tab has it in itself. */
  readonly reach: () => Promise<Type<unknown>>;
}

/** Of `ExpiringOverride` in features/permissions, what this window needs. */
interface EndingException {
  readonly employeeId: string;
  readonly permission: string;
  readonly expiresAt: string;
}

/** The edits that take the place of the file in its window. */
const STEP_TITLES = {
  info: 'تعديل البيانات',
  numbers: 'الرقم الوظيفي والرقم القومي',
  status: 'تغيير الحالة',
  grant: 'منح الدخول',
  reset: 'إعادة تعيين كلمة المرور',
  role: 'إسناد دور',
  all: 'كل ما يستطيع فعله',
} as const;
type Step = keyof typeof STEP_TITLES;
type RecordTab = 'file' | 'access' | 'exceptions';

const ACCOUNT_ACTIONS = [
  HrPermissions.Employees.ChangeStatus,
  HrPermissions.Employees.GrantAccess,
  HrPermissions.Employees.RevokeAccess,
  HrPermissions.Employees.ResetPassword,
  HrPermissions.Employees.Unlock,
  HrPermissions.Employees.AssignRoles,
  HrPermissions.Employees.AssignPermissions,
] as const;

/**
 * An employee (association_docs#174): the side window of «الموظفون» (`?open=<id>`), and with `inPage` the page
 * `/employees/:id` - one body, so the two never differ. Three tabs: «الملف», «الدخول والأدوار», and «الصلاحيات الخاصة» for who
 * may manage exceptions. A button shows only when the reader may use it: the permission, not their own file, and
 * `mayManage` from the API (a person who holds what the reader lacks); in the last two cases a line says why. A person
 * outside the reader's scope is the API's 404 and reads «غير موجود أو خارج نطاقك». Above the tabs stands what the person
 * needs now (`employeeNeeds`, as in their row of the list, association_docs#182).
 *
 * The file, the numbers and the status are edited, and sign-in and a role are given, one step deeper in the same window
 * (association_docs#175): «رجوع», Escape and saving come back to the file, «إغلاق» leaves the person. On the page, where
 * there is no window, the step opens one.
 */
@Component({
  selector: 'app-employee-record',
  imports: [
    AmsAttentionList,
    AmsButton,
    AmsConfirmDialog,
    AmsDrawer,
    AmsIcon,
    AmsLoadError,
    AmsOpener,
    AmsPill,
    AmsRecordTop,
    EmployeeGrantStep,
    EmployeeInfoStep,
    EmployeeNumbersStep,
    EmployeeResetStep,
    EmployeeRoleRemoval,
    EmployeeRoleStep,
    EmployeeStatusStep,
    NgComponentOutlet,
    NgTemplateOutlet,
    RouterLink,
  ],
  providers: [EmployeeUnlock],
  templateUrl: './employee-record.html',
  styleUrl: './employee-record.scss',
})
export class EmployeeRecord {
  private readonly api = inject(EmployeeApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly screens = inject(ActivatedRoute).snapshot.data as Partial<EmployeeRecordRouteData>;
  protected readonly permissions = inject(PermissionService);
  protected readonly HrPermissions = HrPermissions;
  protected readonly IdentityPermissions = IdentityPermissions;
  protected readonly formatDateOnly = formatDateOnly;

  /** Null closes the window. */
  readonly employeeId = input<string | null>(null);
  readonly inPage = input(false);
  /** The tab to open first; an unknown one, or one the reader may not see, is «الملف». */
  readonly startTab = input<string | null>(null);
  /** The step to open as soon as the reader may take it. */
  readonly startStep = input<'role' | 'reset' | null>(null);
  readonly closed = output<void>();
  /** The person changed, so the list under the window is read again. */
  readonly changed = output<void>();

  protected readonly record = safeHttpResource<EmployeeDetail>(() => {
    const id = this.employeeId();
    return id ? `/api/employees/${id}` : undefined;
  });
  protected readonly person = computed(() => (this.record.hasValue() ? this.record.value() : undefined));
  /** For the windows, which open only once the person is read. */
  private readonly detail = computed(() => this.person()!);
  protected readonly missing = computed(() => {
    const status = (this.record.error() as { status?: number } | undefined)?.status;
    return status === 404 || status === 403;
  });

  // ---- the header ----
  protected readonly name = computed(() => {
    const d = this.person();
    return d ? `${d.firstNameAr} ${d.lastNameAr}` : '';
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.person();
    return d ? [{ label: this.statusLabel(d.employmentStatus), tone: this.statusVariant(d.employmentStatus) }] : [];
  });
  protected readonly meta = computed(() => {
    const d = this.person();
    return d ? `${d.employeeNumber} · ${d.departmentNameAr}` : null;
  });

  // ---- the tabs ----
  protected readonly mayExceptions = computed(() => this.permissions.has(HrPermissions.Employees.AssignPermissions));
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.person()
      ? [
          { id: 'file' satisfies RecordTab, label: 'الملف' },
          { id: 'access' satisfies RecordTab, label: 'الدخول والأدوار' },
          ...(this.mayExceptions() ? [{ id: 'exceptions' satisfies RecordTab, label: 'الصلاحيات الخاصة' }] : []),
        ]
      : [],
  );
  /** Another person starts at their own first tab. */
  private readonly picked = linkedSignal<string | null, string | null>({
    source: () => this.employeeId(),
    computation: () => untracked(() => this.startTab()),
  });
  protected readonly tab = computed(() => this.tabs().find((t) => t.id === this.picked())?.id ?? 'file');
  protected pickTab(id: string): void {
    this.wantedStep.set(null);
    this.picked.set(id);
  }
  protected readonly pageLink = computed(() => {
    const id = this.employeeId();
    return id ? `/employees/${id}${this.tab() === 'file' ? '' : `?tab=${this.tab()}`}` : null;
  });

  /** The exceptions screen, read when its tab is first opened; it then stays, so what was marked in it is not lost when the
   * reader looks at another tab. */
  protected readonly overrides = signal<Type<unknown> | null>(null);
  protected readonly exceptionsFor = signal<string | null>(null);
  /** The last line of «الدخول والأدوار», read when that tab is first opened by who may manage exceptions. */
  protected readonly reach = signal<Type<unknown> | null>(null);
  /** Goes up when the person's roles may have changed, so both tabs say anew what the person can do. */
  protected readonly rolesAsOf = signal(0);

  // ---- who may do what ----
  protected readonly isSelf = computed(() => !!this.person() && this.permissions.employeeId() === this.person()?.id);
  /** Holds something the reader lacks, so the API refuses changes to their sign-in and roles. */
  protected readonly above = computed(() => this.person()?.mayManage === false && !this.isSelf());
  protected readonly saysAbove = computed(() => this.above() && ACCOUNT_ACTIONS.some((p) => this.permissions.has(p)));
  protected readonly canUpdate = computed(() => this.permissions.has(HrPermissions.Employees.Update));
  protected readonly canIdentity = computed(
    () => this.canUpdate() && this.permissions.has(HrPermissions.Employees.UpdateIdentity),
  );
  protected readonly canStatus = computed(
    () =>
      this.permissions.has(HrPermissions.Employees.ChangeStatus) &&
      !this.isSelf() &&
      !this.above() &&
      (NEXT_STATUSES[this.person()?.employmentStatus as EmploymentStatus] ?? []).length > 0,
  );
  protected readonly canAssignRoles = computed(() => this.permissions.has(HrPermissions.Employees.AssignRoles));
  protected readonly canChangeRoles = computed(() => this.canAssignRoles() && !this.isSelf() && !this.above());
  protected readonly canReadRoles = computed(() => this.permissions.has(IdentityPermissions.Roles.View));
  protected readonly canPickRoles = computed(
    () => this.canChangeRoles() && this.canReadRoles() && !!this.person()?.canHoldRoles && this.assignedRoles.hasValue(),
  );
  protected readonly noRoles = computed(() => {
    const d = this.person();
    if (!d?.canHoldRoles) return 'لا أدوار. تُسند بعد منح الدخول.';
    return d.hasSystemAccess ? 'لا أدوار بعد، فلا يرى أي صفحة.' : 'لا أدوار له الآن.';
  });
  /** Why «منح الدخول» cannot work for this person now, for who may otherwise press it. */
  protected readonly noGrant = computed(() => {
    const d = this.person();
    if (d?.employmentStatus !== 'Active') return `الدخول للموظف النشط فقط.${this.canStatus() ? ' غيّر الحالة أولًا.' : ''}`;
    return d.email || this.canUpdate() ? null : 'لا بريد إلكترونيًا في ملفه، وبه يسجّل الدخول. اطلب إضافته ممن يعدّل بيانات الموظفين.';
  });
  protected mayAccount(permission: (typeof ACCOUNT_ACTIONS)[number]): boolean {
    return this.permissions.has(permission) && !this.above();
  }

  protected readonly canReset = computed(() => !!this.person()?.hasSystemAccess && this.mayAccount(HrPermissions.Employees.ResetPassword));

  constructor() {
    // Another person: no step, question or refusal of the last one stays.
    effect(() => {
      this.employeeId();
      untracked(() => {
        this.step.set(null);
        this.error.set(null);
        this.changedInStep = false;
        this.confirmRevoke.set(false);
        this.forgetUnlock();
      });
    });
    // After the one above, which leaves the step of the last person.
    effect(() => {
      const wanted = this.wantedStep();
      if (wanted && (wanted === 'role' ? this.canPickRoles() : this.canReset())) untracked(() => this.openStep(wanted));
    });
    inject(ExceptionWrites).onEach(() => this.ending.reload());
    effect(() => {
      const id = this.employeeId();
      if (this.tab() !== 'exceptions') {
        if (untracked(this.exceptionsFor) !== id) this.exceptionsFor.set(null);
        return;
      }
      this.exceptionsFor.set(id);
      if (!untracked(this.overrides)) void this.screens.overrides?.().then((c) => this.overrides.set(c));
    });
    effect(() => {
      if (this.tab() === 'access' && this.mayExceptions() && !untracked(this.reach)) void this.screens.reach?.().then((c) => this.reach.set(c));
    });
  }

  // ---- the step ----
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly step = signal<Step | null>(null);
  /** The step this person was opened for, until it opens or the reader goes elsewhere. */
  private readonly wantedStep = linkedSignal<string | null, 'role' | 'reset' | null>({
    source: () => this.employeeId(),
    computation: () => untracked(() => this.startStep()),
  });
  protected readonly editing = viewChild(EmployeeStep);
  protected readonly stepTitle = computed(() => (this.step() ? (this.editing()?.title() ?? STEP_TITLES[this.step()!]) : ''));
  /** In the record's own window, in place of the file. */
  protected readonly inStep = computed(() => !!this.step() && !this.inPage());
  private opener: HTMLElement | null = null;
  /** The open step has saved something and was not left yet. */
  private changedInStep = false;

  protected openStep(step: Step): void {
    // One of the two «تغيير» links; a browser that does not focus a pressed button leaves the first one.
    this.opener = this.host.querySelector<HTMLElement>('button:focus');
    this.wantedStep.set(null);
    this.step.set(step);
  }

  /** Back to the file, and to the button that opened the step (a window of its own gives the focus back itself). */
  protected leaveStep(): void {
    const step = this.step();
    if (!step || this.editing()?.busy()) return;
    if (this.sessionOver()) {
      this.leaveSession();
      return;
    }
    this.step.set(null);
    // Not before: a failed read would take the step away, and with it a password that is shown once.
    const reads = this.changedInStep;
    this.changedInStep = false;
    if (reads) {
      this.record.reload();
      this.rereadRoles();
    }
    if (this.inPage()) return;
    afterNextRender(
      () => {
        // What was saved may take the opener away («منح الدخول»), so the open tab has the focus then.
        const back = reads ? null : this.opener?.isConnected ? this.opener : this.host.querySelector<HTMLElement>(`[data-opens="${step}"] button, button[data-opens="${step}"]`);
        (back ?? this.host.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus();
      },
      { injector: this.injector },
    );
  }

  /** «كل ما يستطيع فعله»: a step that only reads. «الدخول والأدوار» and «الصلاحيات الخاصة» open it, for who may manage exceptions. */
  protected readonly everything = signal<Type<unknown> | null>(null);
  protected readonly openAll = (): void => {
    this.openStep('all');
    if (!this.everything()) void this.screens.everything?.().then((c) => this.everything.set(c));
    // The link is out of sight now. An edit takes the focus to its first field; here it goes to the way back (on the page
    // the window of the step takes it).
    afterNextRender(() => this.host.querySelector<HTMLElement>('[data-testid="drawer-back"]')?.focus(), { injector: this.injector });
  };

  protected stepChanged(): void {
    this.changedInStep = true;
    this.changed.emit();
  }

  /** After the step gave the focus back, so the step of the role takes it from there. */
  protected leaveToGiveRole(): void {
    this.leaveStep();
    afterNextRender(() => this.openStep('role'), { injector: this.injector });
  }

  protected stepSaved(message: string): void {
    // The step may have been opened from another tab, by the need at the top.
    if (this.step() === 'role') this.pickTab('access');
    this.leaveStep();
    this.toast.show(message, 'success');
    this.removal()?.problem.set(null);
    this.rereadRoles();
    this.reread();
  }

  private rereadRoles(): void {
    this.assignedRoles.reload();
    this.rolesAsOf.update((n) => n + 1);
  }

  protected closeWindow(): void {
    if (this.editing()?.busy()) return;
    if (this.sessionOver()) this.leaveSession();
    else this.closed.emit();
  }

  // ---- after a reset of one's own password: the session is over, and every way out leads to the sign-in page ----
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly resetting = viewChild(EmployeeResetStep);
  protected readonly sessionOver = computed(() => !!this.resetting()?.answer()?.own);
  protected readonly confirmLosing = signal(false);

  /** The pages' `leaveGuard` asks here, and so does «تسجيل الخروج». Nobody leaves while one's own new password is on its way;
   * once it is here the way out is `leaveSession`, wherever the user was going. */
  mayLeave(): boolean | Promise<boolean> {
    if (this.sessionOver()) {
      this.leaveSession();
      // Answered: nothing is being saved, so nobody waits to ask again.
      return Promise.resolve(false);
    }
    return !(this.isSelf() && this.resetting()?.busy());
  }

  /** Any way out but the button: it asks first when a password would be lost. */
  private leaveSession(): void {
    if (this.resetting()?.answer()?.password) this.confirmLosing.set(true);
    else this.toSignIn();
  }

  protected toSignIn(): void {
    this.confirmLosing.set(false);
    this.auth.discardSession();
    void this.router.navigateByUrl('/login');
  }

  private readonly revoking = signal(false);
  protected readonly unlocking = inject(EmployeeUnlock);
  protected readonly busy = computed(() => this.revoking() || this.unlocking.busyFor(this.employeeId() ?? ''));
  protected readonly error = signal<string | null>(null);
  /** Where «فك القفل» was pressed: a refusal shows there. */
  private readonly unlockedFrom = signal<'need' | 'card'>('card');
  private readonly unlockRefusal = computed(() => this.unlocking.refusalFor(this.employeeId() ?? ''));
  protected readonly cardProblem = computed(() => {
    if (this.confirmRevoke()) return null;
    return this.error() ?? (this.unlockedFrom() === 'card' ? this.unlockRefusal() : null);
  });

  // ---- what the person needs now, above the tabs ----
  /** The addresses are texts, so that reading the person or the exceptions again does not start these reads over, and take
   * the need away meanwhile. */
  private readonly endingUrl = computed(() => (this.mayExceptions() && this.person() ? '/api/permissions/expiring' : undefined));
  /** The exceptions that end within the notice period, the nearest first; only for who may manage them. */
  protected readonly ending = safeHttpResource<readonly EndingException[]>(() => this.endingUrl());
  /** Said where the need would stand; the exceptions have a tab of their own, which lists them. */
  protected readonly endingFailed = computed(() => !!this.ending.error() && !this.inStep() && this.tab() !== 'exceptions');
  private readonly endingHere = computed(() => this.ending.value()?.find((x) => x.employeeId === this.employeeId()));
  private readonly namesUrl = computed(() => (this.endingHere() ? '/api/permissions/catalog' : undefined));
  private readonly permissionNames = safeHttpResource<readonly { readonly permission: string; readonly labelAr: string }[]>(() => this.namesUrl());
  private readonly allNeeds = computed(() => {
    const d = this.person();
    if (!d) return [];
    const ends = this.endingHere();
    const facts = {
      ...d,
      exceptionEndsAt: ends?.expiresAt ?? null,
      exceptionLabel: this.permissionNames.value()?.find((c) => c.permission === ends?.permission)?.labelAr,
    };
    return employeeNeeds(facts, this.permissions);
  });
  protected readonly needs = computed<readonly AttentionItem[]>(() =>
    this.allNeeds()
      // Its own tab lists it.
      .filter((n) => n.kind !== 'exception' || this.tab() !== 'exceptions')
      .map((n) => ({
        id: n.kind,
        title: n.text,
        meta: '',
        actions: n.action ? [{ id: n.kind, label: n.action, variant: 'secondary' }] : [],
        busy: n.kind === 'locked' && this.busy(),
        problem: n.kind === 'locked' && this.unlockedFrom() === 'need' ? this.unlockRefusal() : null,
      })),
  );

  protected act(kind: string): void {
    if (kind === 'locked') void this.unlock('need');
    else if (kind === 'noRole') this.openStep('role');
    else if (kind === 'exception') {
      this.pickTab('exceptions');
      this.focusTab();
    }
  }

  // ---- reads ----
  /** A text, so that reading the person again does not start the roles over. */
  private readonly rolesUrl = computed(() => (this.canAssignRoles() && this.person() ? `/api/employees/${this.employeeId()}/roles` : undefined));
  protected readonly assignedRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() => this.rolesUrl());
  /** For both steps that give a role. Not `canPickRoles`: «منح الدخول» also gives one to who could hold none before it. */
  protected readonly allRoles = safeHttpResource<readonly EmployeeRoleAssignment[]>(() =>
    (this.step() === 'grant' || this.step() === 'role') && this.canChangeRoles() && this.canReadRoles() ? '/api/roles' : undefined,
  );
  /** Null until both the roles and those the person holds are read, and when there is none that the reader may give. */
  protected readonly givable = computed(() => {
    const all = this.allRoles.value();
    const held = this.assignedRoles.value();
    const roles = all && held ? givableRoles(all, held) : [];
    return roles.length ? roles : null;
  });
  protected readonly rolesLoading = computed(() => [this.allRoles, this.assignedRoles].some((r) => r.isLoading() && !r.hasValue()));
  /** A read failed for who could otherwise give a role here. */
  protected readonly rolesUnread = computed(() => !!this.allRoles.error() || (this.canReadRoles() && !!this.assignedRoles.error()));

  // ---- the questions ----
  protected readonly confirmRevoke = signal(false);
  protected readonly removal = viewChild(EmployeeRoleRemoval);

  private reread(): void {
    this.record.reload();
    this.changed.emit();
  }

  /** Opens and leaves «إلغاء الدخول»; no refusal goes from the question to the card, or back. */
  protected askRevoke(open: boolean): void {
    this.error.set(null);
    this.forgetUnlock();
    this.confirmRevoke.set(open);
  }

  private forgetUnlock(): void {
    this.unlocking.forget(this.employeeId() ?? '');
  }

  /** A refusal shows in the question. */
  protected async revoke(): Promise<void> {
    if (this.busy()) return;
    const id = this.employeeId();
    this.revoking.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.revokeAccess(this.detail().id));
    } catch (e: unknown) {
      if (this.employeeId() === id) this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.');
      return;
    } finally {
      this.revoking.set(false);
    }
    this.toast.show('أُلغي الدخول.', 'success');
    this.reread();
    if (this.employeeId() !== id) return;
    this.confirmRevoke.set(false);
    this.focusTab();
  }

  protected async unlock(from: 'need' | 'card'): Promise<void> {
    if (this.busy()) return;
    const id = this.detail().id;
    this.error.set(null);
    this.unlockedFrom.set(from);
    if (!(await this.unlocking.unlock(id, 'فُك قفل الحساب.'))) return;
    this.reread();
    if (this.employeeId() === id) this.focusTab();
  }

  /** The pressed button goes away, so the open tab has the focus. On the page the tabs stand in the page frame's top, outside this element. */
  private focusTab(): void {
    afterNextRender(
      () => (this.host.closest('ams-page-frame') ?? this.host).querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus(),
      { injector: this.injector },
    );
  }

  protected roleName(r: EmployeeRoleAssignment): string {
    return roleLabel(r.name, r.nameAr);
  }

  protected statusLabel(status: string): string {
    return EMPLOYMENT_STATUS_LABELS_AR[status as EmploymentStatus] ?? status;
  }

  protected statusVariant(status: string): PillVariant {
    switch (status as EmploymentStatus) {
      case 'Active':
        return 'success';
      case 'Suspended':
        return 'warning';
      case 'Terminated':
        return 'archived';
      default:
        return 'info';
    }
  }

  // ---- the card of the sign-in ----
  private readonly lock = computed(() => this.allNeeds().find((n) => n.kind === 'locked'));
  protected readonly locked = computed(() => !!this.lock());
  protected readonly canUnlock = computed(() => !!this.lock()?.action);
  protected readonly signIn = computed<{ readonly title: string; readonly pill: string; readonly tone: PillVariant }>(() => {
    if (this.locked()) return { title: 'مقفل مؤقتًا', pill: 'مقفل', tone: 'danger' };
    return this.person()?.hasSystemAccess ? { title: 'مفعّل', pill: 'لديه دخول', tone: 'success' } : { title: 'بلا دخول', pill: 'بلا دخول', tone: 'neutral' };
  });
}
