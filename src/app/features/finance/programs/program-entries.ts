import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { ProgramDetail, ProgramEnrollment, ProgramNeedLineOption, SupportEntry } from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';

interface EntryForm {
  readonly id: string | null;
  readonly enrollmentId: string | null;
  readonly kind: string;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly quantity: number | null;
  readonly needLineId: string | null;
  readonly frequency: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly notes: string;
}

export function supportEntryPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  const variant: PillVariant = status === 'Active' ? 'success' : status === 'Paused' ? 'warning' : 'neutral';
  return { variant, label: enumLabel('supportEntryStatus', status) };
}

/**
 * SE-2: «بنود الدعم» - what each enrolled family receives (cash or one of the program's items, a frequency, an optional
 * need line). Entries go on unlinked enrollments only; a monthly sponsorship's enrollment is changed from the sponsorship.
 * Never deleted: «إنهاء» sets the end date.
 */
@Component({
  selector: 'app-program-entries',
  imports: [AmsButton, AmsField, AmsPill],
  templateUrl: './program-entries.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramEntries {
  private readonly api = inject(ProgramsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly entryPill = supportEntryPill;
  protected readonly frequencyOptions: readonly FieldOption[] = enumOptions('supportFrequency');
  protected readonly statusFilters: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('supportEntryStatus')];

  readonly program = input.required<ProgramDetail>();
  readonly enrollments = input.required<readonly ProgramEnrollment[]>();
  readonly changed = output<void>();

  protected readonly canEnroll = computed(() => this.permissions.has(FinancePermissions.Programs.Enroll));
  protected readonly isClosed = computed(() => this.program().status === 'Closed');
  protected readonly status = signal('');
  protected readonly entries = safeHttpResource<readonly SupportEntry[]>(() => {
    const url = `/api/finance/programs/${this.program().id}/entries`;
    const status = this.status();
    return status ? { url, params: { status } } : { url };
  });
  protected readonly rows = computed(() => safeValue(this.entries) ?? []);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** Enrollments an entry may go on: live and not a monthly sponsorship's. */
  protected readonly enrollmentOptions = computed<readonly FieldOption[]>(() =>
    this.enrollments()
      .filter((e) => !e.sponsorshipId && (e.status === 'Active' || e.status === 'Paused'))
      .map((e) => ({ value: e.id, label: e.beneficiaryNameAr ? `${e.familyNameAr} — ${e.beneficiaryNameAr}` : `${e.familyNameAr} (${e.familyNumber})` })),
  );
  protected readonly kindOptions = computed<readonly FieldOption[]>(() => {
    const p = this.program();
    const options: FieldOption[] = [];
    if (p.supportsCash) options.push({ value: 'Cash', label: enumLabel('supportKind', 'Cash') });
    if (p.supportsGoods) options.push({ value: 'Goods', label: enumLabel('supportKind', 'Goods') });
    return options;
  });
  protected readonly itemOptions = computed<readonly FieldOption[]>(() =>
    this.program().items.map((i) => ({ value: i.id, label: `${i.itemNameAr} — ${i.warehouseNameAr}` })),
  );

  protected readonly form = signal<EntryForm | null>(null);
  protected readonly needLines = signal<readonly ProgramNeedLineOption[]>([]);
  protected readonly needLineOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بدون بند احتياج' },
    ...this.needLines().map((l) => ({ value: l.id, label: `${l.needNumber} — ${l.categoryNameAr ?? '—'}${l.isUrgent ? ' (عاجل)' : ''}` })),
  ]);
  private needRequest = 0;

  constructor() {
    effect(() => {
      void this.program().id;
      untracked(() => {
        this.form.set(null);
        this.error.set(null);
        this.status.set('');
      });
    });
  }

  protected newEntry(): void {
    const kind = this.kindOptions()[0]?.value ?? 'Cash';
    this.error.set(null);
    this.needLines.set([]);
    this.form.set({
      id: null,
      enrollmentId: null,
      kind: String(kind),
      amount: null,
      programItemId: null,
      quantity: null,
      needLineId: null,
      frequency: 'Monthly',
      startDate: todayCairo(),
      endDate: '',
      notes: '',
    });
  }

  protected editEntry(e: SupportEntry): void {
    this.error.set(null);
    this.form.set({
      id: e.id,
      enrollmentId: e.enrollmentId,
      kind: e.kind,
      amount: e.amount,
      programItemId: e.programItemId,
      quantity: e.quantity,
      needLineId: e.needLineId,
      frequency: e.frequency,
      startDate: e.startDate,
      endDate: e.endDate ?? '',
      notes: e.notes ?? '',
    });
    void this.loadNeedLines(e.enrollmentId);
  }

  protected patch(patch: Partial<EntryForm>): void {
    this.form.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected pickEnrollment(id: string | null): void {
    this.patch({ enrollmentId: id, needLineId: null });
    this.needLines.set([]);
    if (id) void this.loadNeedLines(id);
  }

  private async loadNeedLines(enrollmentId: string): Promise<void> {
    const no = ++this.needRequest;
    try {
      const rows = await firstValueFrom(this.api.needLines(this.program().id, enrollmentId));
      if (no === this.needRequest) this.needLines.set(rows);
    } catch {
      if (no === this.needRequest) this.needLines.set([]);
    }
  }

  protected toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f) return;
    if (!f.id && !f.enrollmentId) {
      this.error.set('اختر المستفيد.');
      return;
    }
    if (f.kind === 'Cash' && (!f.amount || f.amount <= 0)) {
      this.error.set('اكتب المبلغ.');
      return;
    }
    if (f.kind === 'Goods' && (!f.programItemId || !f.quantity || f.quantity <= 0)) {
      this.error.set('اختر الصنف واكتب الكمية.');
      return;
    }
    if (!f.startDate) {
      this.error.set('اختر تاريخ البدء.');
      return;
    }
    const body = {
      needLineId: f.needLineId || null,
      amount: f.kind === 'Cash' ? f.amount : null,
      programItemId: f.kind === 'Goods' ? f.programItemId : null,
      quantity: f.kind === 'Goods' ? f.quantity : null,
      startDate: f.startDate,
      endDate: f.frequency === 'OneTime' ? null : f.endDate || null,
      frequency: f.frequency,
      notes: f.notes.trim() || null,
    };
    await this.run(async () => {
      if (f.id) {
        await firstValueFrom(this.api.updateEntry(this.program().id, f.id, body));
        this.toast.show('عُدّل بند الدعم.', 'success');
      } else {
        await firstValueFrom(this.api.addEntry(this.program().id, { ...body, enrollmentId: f.enrollmentId!, kind: f.kind }));
        this.toast.show('أُضيف بند الدعم.', 'success');
      }
      this.form.set(null);
    });
  }

  protected async action(e: SupportEntry, action: 'pause' | 'resume' | 'end'): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.entryAction(this.program().id, e.id, action));
      this.toast.show(action === 'pause' ? 'أُوقف البند.' : action === 'resume' ? 'استُؤنف البند.' : 'انتهى البند.', 'success');
    });
  }

  protected whatText(e: SupportEntry): string {
    return e.kind === 'Cash' ? money(e.amount ?? 0) : `${number(e.quantity ?? 0)} ${e.itemNameAr ?? ''}`.trim();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.entries.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
