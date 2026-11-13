import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FAMILY_STATUS_LABELS, type BeneficiarySummary, type FamilyStatus } from '@data/beneficiaries/models/beneficiary.model';
import type { FamilyLendingSummary } from '@data/inventory/models/lending.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { ToastBus } from '@util/toast-bus';
import { safeHttpResource } from '@util/safe-resource';

/**
 * RD2 (R5.3, M1 sm): «تغيير حالة المستفيد» - Active · Waiting · Suspended · Inactive as segments, a reason (3+) for all
 * but Active. Same call as before (`POST /api/families/{id}/status`, `Inventory.Beneficiaries.ChangeStatus`).
 */
@Component({
  selector: 'app-family-status-dialog',
  imports: [AmsDialog, AmsField, AmsSegmented],
  template: `
    <ams-dialog [(open)]="open" title="تغيير حالة المستفيد" [subtitle]="family()?.nameAr ?? null" size="sm" [busy]="busy()" [dirty]="dirty()" testId="family-status-panel" saveLabel="حفظ الحالة" (saved)="save()">
      <div class="dlg-form">
        <ams-segmented label="الحالة الجديدة" [options]="options" [value]="draft()" (valueChange)="pick($event)" />
        @if (draft() !== 'Active') {
          <ams-field label="السبب" kind="textarea" [value]="reason()" [error]="reasonError()" (valueChange)="setReason($any($event) ?? '')" data-testid="family-status-reason" />
        }
        @if ((draft() === 'Suspended' || draft() === 'Inactive') && openUnits() > 0) {
          <p class="note" role="note" data-testid="family-status-lending">
            لدى المستفيد <span dir="ltr">{{ openUnits() }}</span> جهاز معار لم يُعَد بعد — تبقى العهد قائمة حتى تُستلم.
          </p>
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: '../family-shared.scss',
})
export class FamilyStatusDialog {
  private readonly api = inject(BeneficiariesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly family = input<BeneficiarySummary | null>(null);
  readonly saved = output<void>();

  protected readonly options: readonly SegmentOption[] = (['Active', 'Waiting', 'Suspended', 'Inactive'] as const).map((s) => ({ value: s, label: FAMILY_STATUS_LABELS[s] }));
  protected readonly draft = signal<FamilyStatus>('Active');
  protected readonly reason = signal('');
  protected readonly reasonError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** LR W4: the warning before suspending or deactivating a household that still holds lent units. */
  private readonly lendingSummary = safeHttpResource<FamilyLendingSummary>(() => {
    const id = this.family()?.id;
    return id && this.open() ? `/api/families/${id}/lendings/summary` : undefined;
  });
  protected readonly openUnits = computed(() => (this.lendingSummary.hasValue() ? this.lendingSummary.value().openUnits : 0));
  protected readonly dirty = computed(() => this.draft() !== (this.family()?.status ?? 'Active') || !!this.reason());

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.draft.set(this.family()?.status ?? 'Active');
        this.reason.set('');
        this.reasonError.set(null);
        this.error.set(null);
      });
    });
  }

  protected pick(value: string): void {
    this.draft.set(value as FamilyStatus);
  }

  protected setReason(value: string): void {
    this.reason.set(value);
    this.reasonError.set(null);
  }

  protected async save(): Promise<void> {
    const id = this.family()?.id;
    if (!id) return;
    const status = this.draft();
    const reason = this.reason().trim();
    if (status !== 'Active' && reason.length < 3) {
      this.reasonError.set('اكتب سبب تغيير حالة المستفيد (3 أحرف على الأقل).');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.setStatus(id, { status, reason: status === 'Active' ? null : reason }));
      this.toast.show('تم تغيير حالة المستفيد.', 'success');
      this.open.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
