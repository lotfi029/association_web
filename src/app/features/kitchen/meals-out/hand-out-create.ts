import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, mayBeMade, noAnswer } from '@core/errors/lost-answer';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { CreateMealDistributionCommand, NewMealDistributionLine } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker, type SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { FamilyPicker } from './family-picker';

type Mode = 'Beneficiaries' | 'Sponsor' | 'Bulk';
const MODES: readonly SegmentOption[] = (['Beneficiaries', 'Sponsor', 'Bulk'] as const).map((value) => ({ value, label: enumLabel('mealDistributionMode', value) }));

/** What the window opens with: a meal, and the batch it was opened from. */
export interface HandOutPreset {
  readonly mealId?: string | null;
  readonly batchId?: string | null;
}

/** What came of a save. `refusal` = the draft is kept, and why its meals were not handed out. */
export interface HandOutSaved {
  readonly id: string;
  readonly handedOut: boolean;
  readonly refusal: string | null;
}

interface Row {
  readonly key: number;
  readonly familyId: string | null;
  readonly familyLabel: string | null;
  readonly supplierId: string | null;
  readonly supplierLabel: string | null;
  readonly mealId: string;
  readonly quantity: number | null;
  /** An exact batch (`OverrideBatch` only); empty = the one that expires soonest. */
  readonly batchId: string;
}

/**
 * The window of a new hand-out (association_docs#100). Families take one family a row, sponsors one sponsor a row, and only
 * «عام» takes a written receiver. «حفظ وصرف» is two calls: save, then hand out. When the second is refused the draft stays:
 * this window closes and `saved` carries the draft with the server's words, so its own window offers «صرف» again and a second
 * draft is never made. `start` opens it, with a meal or a batch already chosen.
 */
@Component({
  selector: 'app-hand-out-create',
  imports: [AmsButton, AmsField, AmsQuickCreate, AmsSegmented, AmsSupplierLookupPicker, FamilyPicker],
  template: `
    <ams-quick-create
      [(open)]="open"
      [(detailed)]="detailed"
      title="صرف وجبات"
      formKey="hand-out"
      testId="hand-out-create"
      [secondLabel]="canHandOut() ? 'حفظ وصرف' : null"
      saveLabel="حفظ مسودة"
      [showMore]="mode() !== 'Bulk' || canOverride()"
      [busy]="busy()"
      [dirty]="touched()"
      (saved)="save(false)"
      (second)="save(true)"
    >
      @if (fromBatch(); as b) {
        <p class="note note--accent" data-testid="hand-out-from-batch">من الدفعة <bdi dir="ltr">{{ b.number }}</bdi> · بقي {{ number(b.remaining) }} حصة</p>
      }
      <section aria-label="لمن؟">
        <h3 class="section-h">لمن؟</h3>
        <ams-segmented label="نوع الصرف" [options]="modes" [value]="mode()" (valueChange)="setMode($event)" />
      </section>
      <div class="fields">
        <ams-field label="الموعد" kind="date" [value]="plannedDate()" (valueChange)="edit(plannedDate, $event)" />
        @if (mode() === 'Bulk') {
          <ams-field label="المستلم" placeholder="مثال: مسجد الرحمة" [value]="receiver()" (valueChange)="edit(receiver, $event)" />
        }
      </div>
      <section aria-label="الوجبات">
        <h3 class="section-h">الوجبات</h3>
        <ul class="rows">
          @for (row of rows(); track row.key) {
            <li class="row" data-testid="hand-out-row">
              @switch (mode()) {
                @case ('Beneficiaries') {
                  <app-family-picker
                    class="row__who"
                    label="الأسرة"
                    [value]="row.familyId"
                    [selectedLabel]="row.familyLabel"
                    (valueChange)="patch(row.key, { familyId: $event })"
                    (selectedLabelChange)="patch(row.key, { familyLabel: $event })"
                  />
                }
                @case ('Sponsor') {
                  <ams-supplier-lookup-picker
                    class="row__who"
                    label="الكفيل أو المتبرع"
                    type="Donor"
                    placeholder="ابحث بالاسم"
                    [search]="searchSponsors"
                    [selectedLabel]="row.supplierLabel"
                    [value]="row.supplierId"
                    (valueChange)="patch(row.key, { supplierId: $event, supplierLabel: $event ? (sponsorNames.get($event) ?? null) : null })"
                  />
                }
              }
              <ams-field class="row__meal" label="الوجبة" kind="select" [options]="mealOptions()" [value]="row.mealId" (valueChange)="patch(row.key, { mealId: $event ?? '', batchId: '' })" />
              <ams-field class="row__qty" label="الحصص" kind="number" [minValue]="1" [step]="1" [value]="row.quantity" (valueChange)="patch(row.key, { quantity: $event })" />
              @if (detailed() && canOverride()) {
                <ams-field
                  class="row__batch"
                  label="دفعة محددة"
                  kind="select"
                  [optional]="true"
                  emptyLabel="الأقرب انتهاءً (تلقائي)"
                  [options]="batchOptions(row.mealId)"
                  [value]="row.batchId"
                  (valueChange)="patch(row.key, { batchId: $event ?? '' })"
                />
              }
              <div class="row__end">
                <span class="muted">{{ readyText(row.mealId) }}</span>
                @if (rows().length > 1) {
                  <ams-button variant="ghost" size="sm" (click)="removeRow(row.key)">حذف السطر</ams-button>
                }
              </div>
            </li>
          }
        </ul>
        <ams-button variant="secondary" (click)="addRow()">إضافة سطر</ams-button>
        <p class="muted">تُصرف الدفعة الأقرب انتهاءً أولًا.</p>
      </section>
      <div qcDetails>
        @if (mode() !== 'Bulk') {
          <ams-field kind="textarea" label="ملاحظة" [value]="note()" (valueChange)="edit(note, $event)" />
        }
      </div>
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class HandOutCreate {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  readonly saved = output<HandOutSaved>();
  /** No answer came about the hand-out: it may be in the list now. */
  readonly unsure = output<void>();
  private readonly destroyed = inject(DestroyRef);

  protected readonly modes = MODES;
  protected readonly number = number;
  protected readonly canHandOut = computed(
    () => this.permissions.has(KitchenPermissions.MealDistributions.Create) && this.permissions.has(KitchenPermissions.MealDistributions.Confirm),
  );
  private readonly seesBatches = computed(() => this.permissions.has(KitchenPermissions.Stock.View));
  protected readonly canOverride = computed(() => this.seesBatches() && this.permissions.has(KitchenPermissions.MealDistributions.OverrideBatch));

  protected readonly open = signal(false);
  protected readonly detailed = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Something was typed or chosen here (what the window opened with is not that). */
  protected readonly touched = signal(false);

  protected readonly mode = signal<Mode>('Beneficiaries');
  protected readonly plannedDate = signal('');
  /** The written receiver of «عام», kept apart from the note of the other two, so neither is sent as the other. */
  protected readonly receiver = signal('');
  protected readonly note = signal('');
  protected readonly rows = signal<readonly Row[]>([]);
  private nextKey = 0;

  /** The batches that can be handed out now: what is ready of each meal, and the batches a row may name. */
  private readonly batches = safeRxResource({
    params: () => (this.open() && this.seesBatches() ? { status: 'Available' } : undefined),
    stream: ({ params }) => this.api.batches(params),
  });
  private readonly ready = computed(() => (this.batches.hasValue() ? this.batches.value() : []));
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => {
    const names = new Map<string, string>();
    if (this.permissions.has(KitchenPermissions.Meals.View)) for (const m of this.reference.activeMeals().values()) names.set(m.id, m.nameAr);
    for (const b of this.ready()) if (!names.has(b.mealId) && b.mealNameAr) names.set(b.mealId, b.mealNameAr);
    return [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'ar'));
  });

  private readonly presetBatch = signal<string | null>(null);
  /** The batch the window was opened from, while its row still names it. */
  protected readonly fromBatch = computed(() => {
    const id = this.presetBatch();
    return id && this.rows().some((r) => r.batchId === id) ? (this.ready().find((b) => b.id === id) ?? null) : null;
  });

  constructor() {
    // The batch arrives with the read of the batches: its meal and what is left of it go into the first row, never over
    // servings already typed there.
    effect(() => {
      const batch = this.ready().find((b) => b.id === this.presetBatch());
      if (!batch) return;
      untracked(() => {
        const first = this.rows()[0];
        if (!first || first.quantity !== null || (first.mealId && first.mealId !== batch.mealId)) return;
        this.rows.update((rows) => [{ ...first, mealId: batch.mealId, quantity: batch.remaining, batchId: this.canOverride() ? batch.id : '' }, ...rows.slice(1)]);
      });
    });
  }

  /** Opens the window empty, or with a meal or a batch already chosen. */
  start(preset: HandOutPreset = {}): void {
    this.mode.set('Beneficiaries');
    this.plannedDate.set(todayCairo());
    this.receiver.set('');
    this.note.set('');
    this.error.set(null);
    this.touched.set(false);
    this.presetBatch.set(preset.batchId ?? null);
    this.rows.set([this.emptyRow(preset.mealId ?? '')]);
    this.open.set(true);
  }

  private emptyRow(mealId = ''): Row {
    return { key: ++this.nextKey, familyId: null, familyLabel: null, supplierId: null, supplierLabel: null, mealId, quantity: null, batchId: '' };
  }

  protected edit(target: { set(value: string): void }, value: string | null): void {
    target.set(value ?? '');
    this.touched.set(true);
  }

  protected setMode(value: string): void {
    this.mode.set(value as Mode);
    this.error.set(null);
  }

  protected patch(key: number, change: Partial<Row>): void {
    this.rows.update((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
    this.touched.set(true);
  }

  protected addRow(): void {
    this.rows.update((rows) => [...rows, this.emptyRow()]);
  }

  protected removeRow(key: number): void {
    this.rows.update((rows) => rows.filter((r) => r.key !== key));
  }

  /** The names the sponsor searches answered with, so the chosen one stays named. */
  protected readonly sponsorNames = new Map<string, string>();
  protected readonly searchSponsors = async (query: SupplierLookupQuery) => {
    const found = await this.reference.searchSuppliers(query);
    for (const s of found) this.sponsorNames.set(s.id, s.nameAr);
    return found;
  };

  /** «المتاح 62 حصة» of a meal; nothing while it isn't known. */
  protected readyText(mealId: string): string {
    if (!mealId || !this.batches.hasValue()) return '';
    return `المتاح ${number(this.ready().filter((b) => b.mealId === mealId).reduce((n, b) => n + b.remaining, 0))} حصة`;
  }

  protected batchOptions(mealId: string): readonly FieldOption[] {
    return this.ready()
      .filter((b) => b.mealId === mealId && b.remaining > 0)
      .map((b) => ({ value: b.id, label: `${b.number} (بقي ${number(b.remaining)})` }));
  }

  /** What is still missing, in words; null when the hand-out can be sent. */
  private missing(): string | null {
    const mode = this.mode();
    const rows = this.rows();
    if (!this.plannedDate()) return 'اختر الموعد.';
    if (mode === 'Bulk' && !this.receiver().trim()) return 'اكتب المستلم.';
    if (mode === 'Beneficiaries' && rows.some((r) => !r.familyId)) return 'اختر الأسرة في كل سطر.';
    if (mode === 'Sponsor' && rows.some((r) => !r.supplierId)) return 'اختر الكفيل أو المتبرع في كل سطر.';
    if (rows.some((r) => !r.mealId)) return 'اختر الوجبة في كل سطر.';
    if (rows.some((r) => r.quantity === null || !Number.isInteger(r.quantity) || r.quantity < 1)) return 'أدخل عدد الحصص في كل سطر، عددًا صحيحًا أكبر من صفر.';
    return null;
  }

  private command(): CreateMealDistributionCommand {
    const mode = this.mode();
    return {
      mode,
      recipientNote: (mode === 'Bulk' ? this.receiver() : this.note()).trim() || null,
      plannedDate: this.plannedDate(),
      lines: this.rows().map(
        (r): NewMealDistributionLine => ({
          mealId: r.mealId,
          familyId: mode === 'Beneficiaries' ? r.familyId : null,
          supplierId: mode === 'Sponsor' ? r.supplierId : null,
          quantity: r.quantity ?? 0,
          overrideBatchId: this.canOverride() && r.batchId ? r.batchId : null,
          lineId: null,
        }),
      ),
    };
  }

  protected async save(handOut: boolean): Promise<void> {
    const missing = this.missing();
    this.error.set(missing);
    if (missing || this.busy()) return;
    this.busy.set(true);
    try {
      const { id } = await firstValueFrom(this.api.createDistribution(this.command()));
      const refusal = handOut ? await this.handOut(id) : null;
      // Saved: this window is done with, whatever came of the hand-out.
      this.open.set(false);
      this.saved.emit({ id, handedOut: handOut && refusal === null, refusal });
    } catch (e) {
      const unsure = noAnswer(e);
      this.error.set(unsure ? mayBeMade('الصرف', 'قائمة الصرف') : e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.');
      if (unsure && !this.destroyed.destroyed) this.unsure.emit();
    } finally {
      this.busy.set(false);
    }
  }

  /** Hands out the saved draft; the server's words when it refuses. */
  private async handOut(id: string): Promise<string | null> {
    try {
      await firstValueFrom(this.api.dispatch(id));
      return null;
    } catch (e) {
      if (noAnswer(e)) return mayBeDone('الصرف تم');
      return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الصرف.';
    }
  }
}
