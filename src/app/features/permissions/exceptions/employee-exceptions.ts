import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { cairoDateOf, formatDateOnly } from '@util/date';
import { permissionModuleAr } from '@util/permission-modules';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import type { PermissionCatalogEntry, PermissionMap, PermissionSource } from '../models/permission.model';
import { PermissionApiService } from '../services/permission-api.service';
import { ExceptionForm } from './exception-form';
import { exceptionRules, permissionCountAr, type PersonPermission } from './exception-rules';

interface ExceptionRow {
  readonly permission: string;
  readonly label: string;
  readonly state: string;
  readonly tone: PillVariant;
  readonly about: string;
  readonly author: string;
  readonly end: string;
  /** False: a denial that takes away more than the reader holds. The API lets only who holds it all end it. */
  readonly mayCancel: boolean;
}

/**
 * «الصلاحيات الخاصة» of a person (association_docs#180): what was given to them or denied them alone, on top of their roles,
 * with the reason, who made it and its last day. One that has ended says so and comes last. Nothing can be changed on one's
 * own file, or with `readOnly` (a person who holds what the reader lacks); the record around it says why.
 */
@Component({
  selector: 'app-employee-exceptions',
  imports: [AmsButton, AmsConfirmDialog, AmsPill, AmsQuickCreate, ExceptionForm],
  templateUrl: './employee-exceptions.html',
  styleUrl: './employee-exceptions.scss',
})
export class EmployeeExceptions {
  private readonly api = inject(PermissionApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastBus);

  readonly employee = input.required<string>();
  readonly personName = input('');
  readonly readOnly = input(false);
  /** False: what the person holds does not work, as they have no sign-in. */
  readonly signsIn = input(true);
  /** Opens «كل ما يستطيع فعله» in the record around this tab (association_docs#181). */
  readonly showAll = input<(() => void) | null>(null);

  private readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  private readonly map = safeHttpResource<PermissionMap>(() => `/api/employees/${this.employee()}/permissions/map`);
  protected readonly failure = computed(() => {
    const error = this.map.error() ?? this.catalog.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'تعذّر تحميل الصلاحيات الخاصة.';
  });

  /** Null until both reads are here. */
  protected readonly rules = computed(() => exceptionRules(this.catalog.value(), this.map.value(), (p) => this.permissions.has(p)));

  protected readonly canChange = computed(() => !this.readOnly() && this.permissions.employeeId() !== this.employee());

  /** In the order of the catalog, the ended ones last. */
  protected readonly rows = computed<readonly ExceptionRow[]>(() => {
    const made = (this.rules()?.all ?? []).filter((p) => p.source.overrideState !== 'Inherited');
    return [...made.filter((p) => !p.source.isLapsed), ...made.filter((p) => p.source.isLapsed)].map(({ entry, source }) => ({
      permission: entry.permission,
      label: entry.labelAr,
      ...stateOf(source),
      about: [permissionModuleAr(entry), source.reason].filter(Boolean).join(' · '),
      author: source.madeByNameAr ?? '—',
      end: endOf(source),
      mayCancel: this.rules()?.mayLift(entry.permission) ?? false,
    }));
  });

  /** How much the person can do in all, roles included. */
  protected readonly count = computed(() => this.rules()?.working().length ?? 0);
  protected readonly can = computed(() => {
    if (!this.count()) return 'لا صلاحيات له في النظام الآن.';
    const all = permissionCountAr(this.count());
    return this.signsIn() ? `له ${all} من أدواره واستثناءاته.` : `في أدواره واستثناءاته ${all}، ولا تعمل ما دام بلا دخول.`;
  });

  protected readonly adding = signal(false);
  protected readonly form = viewChild(ExceptionForm);

  // ---- cancelling one: asked first, with what the person can do after it ----
  protected readonly cancelling = signal<PersonPermission | null>(null);
  protected readonly busy = signal(false);
  protected readonly cancelError = signal<string | null>(null);
  protected readonly question = computed(() => {
    const one = this.cancelling();
    if (!one) return '';
    const was = one.source.overrideState === 'Granted' ? 'كانت ممنوحة' : 'كانت ممنوعة';
    return `«${one.entry.labelAr}» ${was}. ${this.rules()?.afterCancelling(one) ?? ''}`;
  });

  constructor() {
    // Another person: no window of the last one stays.
    effect(() => {
      this.employee();
      untracked(() => {
        this.adding.set(false);
        this.cancelling.set(null);
      });
    });
  }

  protected askCancel(permission: string): void {
    this.cancelError.set(null);
    this.cancelling.set(this.rules()?.all.find((p) => p.entry.permission === permission) ?? null);
  }

  protected async cancel(): Promise<void> {
    const one = this.cancelling();
    if (!one || this.busy()) return;
    this.busy.set(true);
    this.cancelError.set(null);
    try {
      await firstValueFrom(this.api.reset(this.employee(), one.entry.permission));
      this.cancelling.set(null);
      this.toast.show(one.source.isLapsed ? 'أُلغي الاستثناء.' : 'أُلغي الاستثناء. يسري خلال ربع ساعة على الأكثر.', 'success');
      this.map.reload();
    } catch (e: unknown) {
      this.cancelError.set(e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }

  protected onSaved(): void {
    this.adding.set(false);
    this.toast.show('حُفظ الاستثناء. يسري خلال ربع ساعة على الأكثر.', 'success');
    this.map.reload();
  }
}

function stateOf({ overrideState, isLapsed }: PermissionSource): Pick<ExceptionRow, 'state' | 'tone'> {
  const given = overrideState === 'Granted';
  if (isLapsed) return { state: given ? 'كانت ممنوحة' : 'كانت ممنوعة', tone: 'archived' };
  return given ? { state: 'ممنوحة', tone: 'success' } : { state: 'ممنوعة', tone: 'danger' };
}

function endOf({ expiresAt, isLapsed }: PermissionSource): string {
  if (!expiresAt) return 'بلا نهاية';
  return `${isLapsed ? 'انتهى' : 'ينتهي'} ${formatDateOnly(cairoDateOf(expiresAt))}`;
}
