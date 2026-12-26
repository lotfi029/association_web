import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, noAnswer, SAFE_TO_REPEAT } from '@core/errors/lost-answer';
import { RequestKey, savedBefore } from '@core/errors/request-key';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { CreateKitchenReturnCommand, MaterialQtyInput } from '@data/kitchen/models/kv2.model';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { OUT_KIND_LABELS, type OutKind } from './material-out';
import { StoreItemLine, StoreItemLines, validQty } from './store-item-lines';

const REASONS: readonly FieldOption[] = ['Expired', 'Spoiled', 'Damaged', 'Other'].map((value) => ({ value, label: enumLabel('materialWriteOffReason', value) }));

/** The lines that still hold materials. A finished line may give back what it has left; its waste is closed with it. */
const AT_WORK = ['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose'];
const LINE_STATUSES: Readonly<Record<OutKind, ReadonlySet<string>>> = {
  return: new Set([...AT_WORK, 'Produced', 'ClosedShort']),
  writeOff: new Set(AT_WORK),
};

const NO_LINES: readonly StoreItemLine[] = [{ itemId: '', qty: null }];

/** What was saved: a write-off is a draft, a return is already done. */
export interface MaterialOutSaved {
  readonly id: string;
  readonly kind: OutKind;
}

/**
 * The window of «صادر جديد» (association_docs#98): the kind first, then only its fields. A write-off is saved as a draft and
 * confirmed later; a return goes to its warehouse as it is saved (the API has no draft of one). `kinds` are those the person
 * may make: with one there is nothing to choose. `start` opens it, on a kind when the list or the address names one.
 */
@Component({
  selector: 'app-material-out-create',
  imports: [AmsField, AmsLoadError, AmsLoading, AmsQuickCreate, AmsSegmented, StoreItemLines],
  template: `
    <ams-quick-create
      [(open)]="open"
      [(detailed)]="detailed"
      title="صادر جديد"
      formKey="material-out"
      testId="material-out-create"
      [saveLabel]="saveLabel()"
      [showMore]="kind() === 'writeOff'"
      [busy]="busy()"
      [dirty]="touched()"
      (saved)="save()"
    >
      <section aria-label="النوع">
        <h3 class="section-h">النوع</h3>
        @if (kinds().length > 1) {
          <ams-segmented label="النوع" [options]="kindOptions()" [value]="kind() ?? ''" (valueChange)="setKind($event)" />
        } @else if (kind(); as only) {
          <p class="note">{{ labels[only] }}</p>
        }
      </section>
      @if (kind(); as k) {
        <p class="muted">{{ k === 'return' ? 'يعود إلى المخزن المختار بمجرد الحفظ.' : 'يُحفظ مسودة، ولا يُخصم شيء من المخزن قبل التأكيد.' }}</p>
        @if (k === 'return' && warehouses.error()) {
          <ams-load-error message="تعذّر تحميل المخازن." (retried)="warehouses.reload()" />
        }
        <div class="fields">
          @if (k === 'return') {
            <ams-field label="إلى المخزن" kind="select" [options]="warehouseOptions()" [value]="warehouseId()" (valueChange)="setWarehouse($event)" />
          } @else {
            <ams-field label="السبب" kind="select" [options]="reasons" [value]="reason()" (valueChange)="edit(reason, $event)" />
          }
          @if (seesLines()) {
            <ams-field
              label="البند"
              kind="select"
              [optional]="true"
              [emptyLabel]="k === 'return' ? 'مرتجع عام (من المشترك)' : 'لا يخص بندًا'"
              [options]="lineOptions()"
              [value]="lineId()"
              (valueChange)="setLine($event)"
            />
          }
        </div>
        @if (k === 'return') {
          <ams-field label="السبب" [optional]="true" [value]="returnReason()" (valueChange)="edit(returnReason, $event)" />
        }
        <section aria-label="الأصناف">
          <h3 class="section-h">الأصناف</h3>
          @if (store.error()) {
            <ams-load-error message="تعذّر تحميل أصناف المخزن." (retried)="store.reload()" />
          } @else if (!store.hasValue()) {
            <ams-loading />
          } @else if (!storeItems().length && !misfits().length) {
            <p class="note">لا أصناف في {{ storeName() }}.</p>
          } @else {
            @if (lineId()) {
              <p class="note">الأصناف والأرصدة من {{ storeName() }}، مخزن البند.</p>
            }
            <app-store-item-lines [storeItems]="storeItems()" [sharedOnly]="!lineId()" [lines]="lines()" (linesChange)="setLines($event)" />
            @for (why of misfits(); track why) {
              <p class="refusal" role="alert">{{ why }}</p>
            }
          }
        </section>
      }
      <div qcDetails>
        @if (kind() === 'writeOff') {
          <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="edit(notes, $event)" />
        }
      </div>
      @if (error(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MaterialOutCreate {
  private readonly api = inject(KitchenRunsApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  readonly kinds = input<readonly OutKind[]>([]);
  readonly saved = output<MaterialOutSaved>();
  /** No answer came about the record, or it was saved before: it may be in the list now. */
  readonly unsure = output<void>();
  private readonly destroyed = inject(DestroyRef);

  protected readonly labels = OUT_KIND_LABELS;
  protected readonly reasons = REASONS;
  protected readonly kindOptions = computed<readonly SegmentOption[]>(() => this.kinds().map((value) => ({ value, label: OUT_KIND_LABELS[value] })));

  /** Of a return only: a write-off is a draft, and moves nothing. */
  private readonly once = new RequestKey();
  protected readonly open = signal(false);
  protected readonly detailed = signal(false);
  protected readonly busy = signal(false);
  /** Something was typed or chosen here (the kind alone is not that). */
  protected readonly touched = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly chosen = signal<OutKind | null>(null);
  /** With one kind there is nothing to choose; one that may not be made is never on. */
  protected readonly kind = computed(() => (this.kinds().length === 1 ? this.kinds()[0] : (this.kinds().find((k) => k === this.chosen()) ?? null)));
  protected readonly lineId = signal('');
  protected readonly warehouseId = signal('');
  /** The two reasons are apart: one is chosen, the other written, so neither is sent as the other. */
  protected readonly reason = signal('');
  protected readonly returnReason = signal('');
  protected readonly notes = signal('');
  protected readonly lines = signal(NO_LINES);
  protected readonly saveLabel = computed(() => {
    const kind = this.kind();
    if (!kind) return 'حفظ';
    return kind === 'return' ? 'حفظ وإرجاع' : 'حفظ مسودة';
  });

  protected readonly seesLines = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  private readonly allLines = safeRxResource({ params: () => (this.open() && this.seesLines() ? {} : undefined), stream: () => this.production.lines({}) });
  /** Where the API takes the goods from: the line's own warehouse, or the kitchen's default one (null). A return leaves it as
   * it is saved, a write-off when it is confirmed. */
  private readonly takenFrom = computed(() => (this.allLines.hasValue() ? this.allLines.value().find((l) => l.id === this.lineId())?.warehouseId : null) ?? null);
  protected readonly store = safeRxResource({
    params: () => (this.open() ? { warehouseId: this.takenFrom() } : undefined),
    stream: ({ params }) => this.production.store(params.warehouseId),
  });
  protected readonly storeItems = computed(() => (this.store.hasValue() ? this.store.value().items.filter((i) => i.qty > 0) : []));
  protected readonly storeName = computed(() => {
    const name = this.store.hasValue() ? this.store.value().storeNameAr : null;
    return name ? `«${name}»` : 'مخزن المطبخ';
  });

  /** The items that were in the rows as the line changed, with their names: what they were chosen from may be another store. */
  private readonly carried = signal<ReadonlyMap<string, string>>(new Map());
  /** Why such a row does not fit the store its goods would be taken from now. It is not sent until it is changed. */
  protected readonly misfits = computed<readonly string[]>(() => {
    if (!this.store.hasValue()) return [];
    const held = new Map(this.storeItems().map((i) => [i.itemId, this.lineId() ? i.qty : i.shared]));
    return this.lines().flatMap(({ itemId, qty }) => {
      const name = this.carried().get(itemId);
      const there = held.get(itemId);
      if (name === undefined) return [];
      if (there === undefined) return [`«${name}» غير موجود في ${this.storeName()}. اختر صنفًا آخر أو احذف سطره.`];
      return (qty ?? 0) > there ? [`المتاح من «${name}» في ${this.storeName()} ${number(there)} فقط.`] : [];
    });
  });

  protected readonly lineOptions = computed<readonly FieldOption[]>(() => {
    const kind = this.kind();
    if (!kind || !this.allLines.hasValue()) return [];
    return this.allLines
      .value()
      .filter((l) => LINE_STATUSES[kind].has(l.status))
      .map((l) => ({ value: l.id, label: `${l.displayNameAr ?? l.mealNameAr ?? '—'} (${l.number})` }));
  });

  /** Main warehouses; the server takes an active one only. */
  protected readonly warehouses = safeRxResource({ params: () => (this.open() && this.kind() === 'return' ? {} : undefined), stream: () => this.lookups.warehouses('Main') });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.hasValue() ? this.warehouses.value() : []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  /** Opens the window empty; on `kind` when it is given and may be made. */
  start(kind: OutKind | null = null): void {
    this.once.renew();
    this.chosen.set(kind);
    this.lineId.set('');
    this.carried.set(new Map());
    this.warehouseId.set('');
    this.reason.set('');
    this.returnReason.set('');
    this.notes.set('');
    this.lines.set(NO_LINES);
    this.detailed.set(false);
    this.error.set(null);
    this.touched.set(false);
    this.open.set(true);
  }

  /** The items stay, and are looked at again in the store they would leave now. The line does not, as each kind offers its own. */
  protected setKind(value: string): void {
    const kind = this.kinds().find((k) => k === value);
    if (!kind || kind === this.kind()) return;
    this.chosen.set(kind);
    if (this.lineId()) this.moveTo('');
    this.detailed.set(false);
    this.error.set(null);
  }

  protected edit(target: { set(value: string): void }, value: string | null): void {
    target.set(value ?? '');
    this.touched.set(true);
  }

  protected setLine(id: string | null): void {
    this.moveTo(id ?? '');
    this.touched.set(true);
  }

  private moveTo(lineId: string): void {
    const names = new Map(this.storeItems().map((i) => [i.itemId, i.itemNameAr ?? '—']));
    this.carried.update((before) => new Map(this.lines().flatMap(({ itemId }) => (itemId ? [[itemId, names.get(itemId) ?? before.get(itemId) ?? '—'] as const] : []))));
    this.lineId.set(lineId);
    this.error.set(null);
  }

  /** The only warehouse picks itself: that is not something typed here. */
  protected setWarehouse(id: string | null): void {
    this.warehouseId.set(id ?? '');
    if (this.warehouseOptions().length > 1) this.touched.set(true);
  }

  protected setLines(lines: readonly StoreItemLine[]): void {
    this.lines.set(lines);
    this.touched.set(true);
  }

  /** What is still missing or wrong, in words; null when it can be sent. */
  private missing(): string | null {
    const kind = this.kind();
    const lines = this.lines();
    if (!kind) return 'اختر النوع.';
    if (kind === 'return' && !this.warehouseId()) return 'اختر المخزن.';
    if (kind === 'writeOff' && !this.reason()) return 'اختر السبب.';
    if (lines.some((l) => !l.itemId)) return 'اختر الصنف في كل سطر.';
    if (new Set(lines.map((l) => l.itemId)).size < lines.length) return 'كل صنف مرة واحدة.';
    if (lines.some((l) => !validQty(l.qty))) return 'الكمية أكبر من صفر، بثلاث خانات عشرية على الأكثر.';
    if (!this.store.hasValue()) return 'لم تُقرأ أصناف المخزن بعد. انتظر ظهورها ثم احفظ.';
    if (this.misfits().length) return 'عدّل الأصناف التي لا يكفيها المخزن أولًا.';
    return null;
  }

  private items(): MaterialQtyInput[] {
    return this.lines().map((l) => ({ itemId: l.itemId, qty: l.qty ?? 0 }));
  }
  private returnCommand(): CreateKitchenReturnCommand {
    return { lineId: this.lineId() || null, targetWarehouseId: this.warehouseId(), reason: this.returnReason().trim() || null, lines: this.items() };
  }

  private async send(kind: OutKind): Promise<string> {
    const command = this.returnCommand();
    const call =
      kind === 'return'
        ? this.once.send((key) => this.api.createReturn(command, key), command)
        : this.api.createWriteOff({ lineId: this.lineId() || null, reason: this.reason(), notes: this.notes().trim() || null, lines: this.items() });
    return (await firstValueFrom<{ readonly id: string }>(call)).id;
  }

  protected async save(): Promise<void> {
    const kind = this.kind();
    const missing = kind === 'return' && this.once.repeats(this.returnCommand()) ? null : this.missing();
    this.error.set(missing);
    if (missing || !kind || this.busy()) return;
    this.busy.set(true);
    try {
      const id = await this.send(kind);
      this.open.set(false);
      this.saved.emit({ id, kind });
    } catch (e) {
      const lost = kind === 'return' ? SAFE_TO_REPEAT : mayBeMade('الصادر', 'قائمة الصادر');
      this.error.set(noAnswer(e) ? lost : e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.');
      if ((noAnswer(e) || savedBefore(e)) && !this.destroyed.destroyed) this.unsure.emit();
      // Someone else may have taken from the store: show what it holds now.
      this.store.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
