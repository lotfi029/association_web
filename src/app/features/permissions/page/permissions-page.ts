import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { cairoEndOfDayInstant, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { I18nService } from '@core/i18n/i18n.service';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import {
  AmsPermissionMatrix,
  PermissionMatrixBadge,
  PermissionMatrixChange,
  PermissionMatrixEntry,
  PermissionMatrixRow,
  PermissionMatrixState,
} from '@ui/permission-matrix/permission-matrix';
import type {
  EmployeePickerEntry,
  ExpiringOverride,
  OverrideBatchItem,
  PermissionCatalogEntry,
  PermissionExplanation,
  PermissionMap,
  PermissionOverrideState,
  PermissionSource,
  PermissionWriteState,
} from '../models/permission.model';
import { toWriteState } from '../models/permission.model';
import { PermissionApiService } from '../services/permission-api.service';
import { safeHttpResource } from '@util/safe-resource';

function overrideStateToMatrixState(state: PermissionOverrideState): PermissionMatrixState {
  return state === 'Inherited' ? 'inherited' : state === 'Granted' ? 'granted' : 'denied';
}

function matrixStateToOverrideState(state: PermissionMatrixState): PermissionOverrideState {
  return state === 'inherited' ? 'Inherited' : state === 'granted' ? 'Granted' : 'Denied';
}

/**
 * H5 — the permission matrix. No prototype exists for this screen (the plan's own note); built out
 * of the prototype's existing vocabulary (`.check`, `.rows`, pills) via `ui/permission-matrix` in
 * `'tri'` mode.
 *
 * Two write paths share one screen: the sticky-footer batch save (the dirty `pendingStates`/
 * `pendingExpiry` maps below) and per-row quick actions (grant/deny/reset, wired directly to their
 * own endpoints from the expansion panel). Quick actions are gated on `pendingStates` being empty —
 * mixing them would race: a quick `grant` mutates the server while `pendingStates` still holds
 * diffs computed against the pre-grant state, and the next batch save would either no-op or
 * silently revert it.
 */
@Component({
  selector: 'app-permissions-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPermissionMatrix],
  templateUrl: './permissions-page.html',
  styleUrl: './permissions-page.scss',
})
export class PermissionsPage {
  private readonly api = inject(PermissionApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly i18n = inject(I18nService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);

  // ─── catalog / picker / expiring — load once, independent of the selected employee ─────────
  protected readonly catalogResource = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  protected readonly pickerResource = safeHttpResource<readonly EmployeePickerEntry[]>(() => '/api/permissions/employee-picker');
  protected readonly expiringResource = safeHttpResource<readonly ExpiringOverride[]>(() => '/api/permissions/expiring');

  protected readonly catalog = computed<readonly PermissionMatrixEntry[]>(() =>
    (this.catalogResource.value() ?? []).map((e) => ({
      permission: e.permission,
      module: e.module,
      entity: e.entity,
      action: e.action,
      labelAr: e.labelAr,
      isDangerous: e.isDangerous,
      impliedBy: e.impliedBy,
    })),
  );

  private readonly labelByPermission = computed(() => new Map(this.catalog().map((e) => [e.permission, e.labelAr])));
  private labelFor(permission: string): string {
    return this.labelByPermission().get(permission) ?? permission;
  }

  /** `impliedBy` is a single prerequisite link per permission, so both chains below are plain
   * walks, not a general graph search — `ancestorsOf` follows the chain up to the root
   * prerequisite; `descendantsOf` follows the (pre-built) reverse map down to every permission
   * that ultimately requires the given one. Used only to render informational badges — the actual
   * cascade (`ExpandImplications`/`ExpandDenials`) is computed server-side; only the rows the user
   * explicitly clicked are ever sent. */
  private readonly impliedByOf = computed(() => new Map(this.catalog().filter((e) => e.impliedBy).map((e) => [e.permission, e.impliedBy!])));
  private readonly dependentsOf = computed(() => {
    const map = new Map<string, string[]>();
    for (const [permission, requires] of this.impliedByOf()) {
      const list = map.get(requires) ?? [];
      list.push(permission);
      map.set(requires, list);
    }
    return map;
  });

  private ancestorsOf(permission: string): readonly string[] {
    const result: string[] = [];
    let current = this.impliedByOf().get(permission);
    while (current) {
      result.push(current);
      current = this.impliedByOf().get(current);
    }
    return result;
  }

  private descendantsOf(permission: string): readonly string[] {
    const result: string[] = [];
    const stack = [...(this.dependentsOf().get(permission) ?? [])];
    while (stack.length > 0) {
      const next = stack.pop()!;
      result.push(next);
      stack.push(...(this.dependentsOf().get(next) ?? []));
    }
    return result;
  }

  protected readonly employeeOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر موظفًا…' },
    ...(this.pickerResource.value() ?? []).map((e) => ({
      value: e.employeeId,
      label: `${e.firstNameAr} ${e.lastNameAr} (${e.employeeNumber})`,
    })),
  ]);

  protected readonly expiringCardItems = computed(() => {
    const items = this.expiringResource.value();
    const employees = this.pickerResource.value();
    if (!items || !employees || this.catalog().length === 0) return null;
    const nameByEmployee = new Map(employees.map((e) => [e.employeeId, `${e.firstNameAr} ${e.lastNameAr}`]));
    return items.map((item) => ({
      ...item,
      employeeName: nameByEmployee.get(item.employeeId) ?? item.employeeId,
      permissionLabel: this.labelFor(item.permission),
    }));
  });

  // ─── selected employee ────────────────────────────────────────────────────────────────────
  protected readonly selectedEmployeeId = signal<string | null>(null);

  /** D3 (design v2): the employee's «الصلاحيات الخاصة» tab opens this screen on its employee (D-4), who can't be changed
   * there: the window or page around it is that person's. */
  readonly employee = input<string | null>(null);
  /** association_docs#174: the reader may not act on this employee, so the matrix only shows. The caller says why. */
  readonly readOnly = input(false);
  private readonly preselect = effect(() => {
    const id = this.employee();
    if (id) untracked(() => this.selectEmployee(id));
  });

  protected readonly isSelf = computed(() => {
    const id = this.selectedEmployeeId();
    const self = this.permissions.employeeId();
    return !!id && !!self && id === self;
  });

  /** Disabled while a batch is pending — switching employees mid-edit is the fastest way to
   * write one person's overrides onto another, and there is no confirm dialog in `ui/` to lean
   * on. */
  protected readonly pickerDisabled = computed(() => this.pendingStates().size > 0);

  protected selectEmployee(id: string | null): void {
    if (this.pickerDisabled()) return;
    this.selectedEmployeeId.set(id);
    this.discardPending();
    this.expandedPermission.set(null);
    this.staleNoteVisible.set(false);
  }

  protected readonly mapResource = safeHttpResource<PermissionMap>(() => {
    const id = this.selectedEmployeeId();
    return id ? `/api/employees/${id}/permissions/map` : undefined;
  });

  private readonly serverByPermission = computed(() => {
    const map = new Map<string, PermissionSource>();
    for (const p of this.mapResource.value()?.permissions ?? []) map.set(p.permission, p);
    return map;
  });

  /** A lapsed override is invisible to evaluation (deny-always-wins semantics only apply to a
   * LIVE override) — `overrideState` still reports the stale "Granted"/"Denied" the row used to
   * carry, but the matrix must render and diff against "Inherited", or a lapsed row would appear
   * to still be explicitly set and clicking "وراثة" on it would wrongly register as a change. */
  private effectiveServerState(permission: string): PermissionOverrideState {
    const src = this.serverByPermission().get(permission);
    if (!src || src.isLapsed) return 'Inherited';
    return src.overrideState;
  }

  /** R2's one documented exception to "never re-label a 404 as a permission message": the
   * employee picker is org-wide and unscoped by design, while every read/write below it is
   * scope-checked — a department-scoped manager can pick an out-of-scope employee here and get
   * `Employee.NotFound` back, which is really a scope violation in disguise (the client knows the
   * employee exists, since the picker just rendered them). Everywhere else in this app, a 404
   * stays a 404. */
  private messageForPermissionError(error: HttpErrorResponse): string {
    if (this.errorDisplay.problemOf(error)?.title === 'Employee.NotFound') {
      return 'هذا الموظف خارج نطاق صلاحياتك.';
    }
    return this.errorDisplay.messageFor(error);
  }

  protected readonly mapErrorMessage = computed(() => {
    const error = this.mapResource.error();
    return error instanceof HttpErrorResponse ? this.messageForPermissionError(error) : null;
  });

  // ─── grant-lack guard (G6, verified against GrantOverrideHandler/ApplyOverrideBatchHandler) ──
  // Bypassed by `Identity.Roles.AssignPermissions` specifically — NOT `HR.Employees.AssignPermissions`,
  // which only gates access to this screen. Denying is not gated the same way (denying beyond your
  // own permissions is not an escalation), so this only ever locks the "سماح" segment.
  protected readonly canBypassGrantLack = computed(() => this.permissions.has(IdentityPermissions.Roles.AssignPermissions));

  // ─── the matrix's row state ───────────────────────────────────────────────────────────────
  protected readonly pendingStates = signal<ReadonlyMap<string, PermissionWriteState>>(new Map());
  /** `YYYY-MM-DD` the user picked, or `null` for "no expiry" — converted to a Cairo end-of-day
   * instant only at submit time (`cairoEndOfDayInstant`). */
  protected readonly pendingExpiry = signal<ReadonlyMap<string, string | null>>(new Map());
  protected readonly reason = signal('');
  protected readonly filterText = signal('');
  protected readonly expandedPermission = signal<string | null>(null);

  protected readonly rows = computed<ReadonlyMap<string, PermissionMatrixRow>>(() => {
    const server = this.serverByPermission();
    const pending = this.pendingStates();
    const selfGuard = this.isSelf();
    const readOnly = this.readOnly();
    const bypass = this.canBypassGrantLack();

    // Implication badges are informational only — derived purely from THIS session's pending
    // changes, never sent to the server, which recomputes the real fixed point on save.
    const impliedRequiredFrom = new Map<string, string>();
    const impliedDeniedFrom = new Map<string, string>();
    for (const [permission, state] of pending) {
      if (state === 'Granted') {
        for (const ancestor of this.ancestorsOf(permission)) {
          if (!impliedRequiredFrom.has(ancestor)) impliedRequiredFrom.set(ancestor, permission);
        }
      } else if (state === 'Denied') {
        for (const descendant of this.descendantsOf(permission)) {
          if (!impliedDeniedFrom.has(descendant)) impliedDeniedFrom.set(descendant, permission);
        }
      }
    }

    const result = new Map<string, PermissionMatrixRow>();
    for (const entry of this.catalog()) {
      const src = server.get(entry.permission);
      const serverState = overrideStateToMatrixState(this.effectiveServerState(entry.permission));
      const pendingWrite = pending.get(entry.permission);
      const state: PermissionMatrixState =
        pendingWrite === undefined
          ? serverState
          : pendingWrite === 'Reset'
            ? 'inherited'
            : pendingWrite === 'Granted'
              ? 'granted'
              : 'denied';
      const dirty = pendingWrite !== undefined;

      const badges: PermissionMatrixBadge[] = [];
      if (src?.isLapsed) badges.push({ text: 'انتهى', variant: 'archived' });
      const requiredFor = impliedRequiredFrom.get(entry.permission);
      if (requiredFor) badges.push({ text: `مطلوبة ضمنًا لأجل ${this.labelFor(requiredFor)}`, variant: 'warning' });
      const deniedVia = impliedDeniedFrom.get(entry.permission);
      if (deniedVia) badges.push({ text: `ستُمنع ضمنًا عبر ${this.labelFor(deniedVia)}`, variant: 'danger' });

      const note =
        !dirty && state === 'inherited' && (src?.grantingRoles.length ?? 0) > 0
          ? `عبر: ${src!.grantingRoles.map((r) => roleLabel(r)).join('، ')}`
          : undefined;

      const lacksPermission = !bypass && !this.permissions.has(entry.permission);

      result.set(entry.permission, {
        state,
        dirty,
        locked: selfGuard || readOnly,
        grantLocked: !selfGuard && !readOnly && lacksPermission,
        lockedReason: selfGuard
          ? 'لا يمكنك تعديل تجاوزات صلاحياتك الخاصة.'
          : readOnly
            ? 'هذا الموظف يملك صلاحيات لا تملكها.'
            : lacksPermission
            ? 'لا تملك هذه الصلاحية بنفسك — يمكنك منعها، لكن لا يمكنك منحها دون صلاحية إسناد الصلاحيات.'
            : undefined,
        note,
        badges,
      });
    }
    return result;
  });

  protected onStateChanged(change: PermissionMatrixChange): void {
    const serverState = overrideStateToMatrixState(this.effectiveServerState(change.permission));
    const nextStates = new Map(this.pendingStates());
    const nextExpiry = new Map(this.pendingExpiry());
    if (change.state === serverState) {
      nextStates.delete(change.permission);
      nextExpiry.delete(change.permission);
    } else {
      nextStates.set(change.permission, toWriteState(matrixStateToOverrideState(change.state)));
      if (change.state === 'inherited') nextExpiry.delete(change.permission);
    }
    this.pendingStates.set(nextStates);
    this.pendingExpiry.set(nextExpiry);
  }

  protected setPendingExpiry(permission: string, dateOnly: string | null): void {
    const next = new Map(this.pendingExpiry());
    if (dateOnly) next.set(permission, dateOnly);
    else next.delete(permission);
    this.pendingExpiry.set(next);
  }

  // ─── explain (click, not hover) ───────────────────────────────────────────────────────────
  protected readonly explanationResource = safeHttpResource<PermissionExplanation>(() => {
    const employeeId = this.selectedEmployeeId();
    const permission = this.expandedPermission();
    return employeeId && permission
      ? `/api/employees/${employeeId}/permissions/${encodeURIComponent(permission)}/explain`
      : undefined;
  });

  protected readonly explanationText = computed(() => {
    const explanation = this.explanationResource.value();
    if (!explanation) return null;
    return this.i18n.t(`permissions.explain.${explanation.explanationKey}`, {
      roles: explanation.grantingRoles.map((r) => roleLabel(r)).join('، ') || '—',
    });
  });

  protected onExplainRequested(permission: string): void {
    this.expandedPermission.set(this.expandedPermission() === permission ? null : permission);
    this.quickError.set(null);
  }

  // ─── batch save (the sticky footer) ──────────────────────────────────────────────────────
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly staleNoteVisible = signal(false);

  protected discardPending(): void {
    this.pendingStates.set(new Map());
    this.pendingExpiry.set(new Map());
    this.reason.set('');
    this.saveError.set(null);
  }

  protected async saveBatch(): Promise<void> {
    const employeeId = this.selectedEmployeeId();
    if (!employeeId || this.pendingStates().size === 0) return;
    if (!this.reason().trim()) {
      this.saveError.set('سبب هذا التغيير مطلوب.');
      return;
    }
    const items: OverrideBatchItem[] = [...this.pendingStates()].map(([permission, state]) => {
      const dateOnly = this.pendingExpiry().get(permission) ?? null;
      return { permission, state, expiresAt: dateOnly ? cairoEndOfDayInstant(dateOnly) : null };
    });
    this.saving.set(true);
    this.saveError.set(null);
    try {
      await firstValueFrom(this.api.batch(employeeId, this.reason().trim(), items));
      this.toast.show('تم حفظ التغييرات.', 'success');
      this.discardPending();
      this.expandedPermission.set(null);
      this.mapResource.reload();
      this.expiringResource.reload();
      this.staleNoteVisible.set(true);
    } catch (error: unknown) {
      this.saveError.set(error instanceof HttpErrorResponse ? this.messageForPermissionError(error) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }

  // ─── quick actions (single-item routes) — only while pendingStates is empty ──────────────
  protected readonly quickBusy = signal(false);
  protected readonly quickError = signal<string | null>(null);
  protected readonly quickReason = signal('');
  protected readonly quickExpiry = signal('');

  protected readonly canUseQuickActions = computed(() => this.pendingStates().size === 0 && !this.isSelf() && !this.readOnly());

  protected async quickApply(permission: string, action: 'grant' | 'deny' | 'reset'): Promise<void> {
    const employeeId = this.selectedEmployeeId();
    if (!employeeId || !this.canUseQuickActions()) return;
    if (action !== 'reset' && !this.quickReason().trim()) {
      this.quickError.set('سبب هذا التغيير مطلوب.');
      return;
    }
    this.quickBusy.set(true);
    this.quickError.set(null);
    try {
      const expiresAt = this.quickExpiry() ? cairoEndOfDayInstant(this.quickExpiry()) : null;
      if (action === 'grant') {
        await firstValueFrom(this.api.grant(employeeId, permission, this.quickReason().trim(), expiresAt));
      } else if (action === 'deny') {
        await firstValueFrom(this.api.deny(employeeId, permission, this.quickReason().trim(), expiresAt));
      } else {
        await firstValueFrom(this.api.reset(employeeId, permission));
      }
      this.toast.show('تم تنفيذ الإجراء.', 'success');
      this.quickReason.set('');
      this.quickExpiry.set('');
      this.expandedPermission.set(null);
      this.mapResource.reload();
      this.expiringResource.reload();
      this.staleNoteVisible.set(true);
    } catch (error: unknown) {
      this.quickError.set(error instanceof HttpErrorResponse ? this.messageForPermissionError(error) : 'حدث خطأ.');
    } finally {
      this.quickBusy.set(false);
    }
  }

  protected formatExpiresAt(value: string | null): string {
    return formatInstantCairo(value);
  }
}
