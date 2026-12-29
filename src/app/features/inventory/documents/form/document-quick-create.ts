import { Component, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { todayCairo } from '@core/date/date';
import type { DocType, IssueTo, ReceiptKind } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { ADJUSTMENT_REASONS, DOC_META, warehouseFields } from '../shared/document-rules';
import { FamilyPicker } from '../shared/pickers';

/**
 * Only a new count starts here, until association_docs#239; the other types are typed in `../draft/draft-window.ts` (association_docs#238).
 * INV3-W2 (FW pattern B): «مستند جديد» opens this window first with the type's main choices (prototype `headerFields`):
 * - OB: the warehouse;  PR: the warehouse, purchase or donation, the supplier or donor;
 * - SI: the warehouse and «صرف إلى» (a family, or internal use with its reason; «مطبخ» is shown off - the kitchen link is
 *   deferred, API `Issue.KitchenNotAvailable`);  ST: from and to;  SA: the warehouse and the reason.
 * «متابعة» opens the one document page (`/inventory/documents/new`) with them as query prefills; the page is the only
 * place that saves. The warehouses are the caller's own operable ones; with none the window says so and opens nothing.
 */
@Component({
  selector: 'app-document-quick-create',
  imports: [AmsQuickCreate, AmsField, AmsSupplierLookupPicker, FamilyPicker],
  template: `
    <ams-quick-create
      [(open)]="open"
      [title]="title()"
      saveLabel="متابعة"
      [showMore]="false"
      testId="document-quick-create"
      (saved)="go()"
    >
      @if (scope.warehouseScopeError()) {
        <p class="inline-error" role="alert">تعذّر تحميل المخازن. حدّث الصفحة وحاول مرة أخرى.</p>
      } @else if (warehouseOptions().length === 0) {
        <p class="inline-error" role="alert">لا يوجد مخزن مسند إليك — اطلب من مدير المخزون إسنادك إلى مخزن.</p>
      } @else {
        <div class="formgrid">
          @if (fields().source) {
            <ams-field
              label="من مخزن"
              kind="select"
              data-testid="dq-source"
              [options]="warehouseOptions()"
              [value]="sourceId()"
              (valueChange)="sourceId.set($any($event) ?? '')"
            />
          }
          @if (fields().target) {
            <ams-field
              [label]="type() === 'StockTransfer' ? 'إلى مخزن' : 'المخزن'"
              kind="select"
              data-testid="dq-target"
              [options]="type() === 'StockTransfer' ? targetOptions() : warehouseOptions()"
              [value]="targetId()"
              (valueChange)="targetId.set($any($event) ?? '')"
            />
          }
          @if (type() === 'PurchaseReceipt') {
            <ams-field label="نوع الاستلام" kind="select" [options]="kindOptions" [value]="receiptKind()" (valueChange)="setKind($any($event))" />
            <ams-supplier-lookup-picker
              [label]="receiptKind() === 'Donation' ? 'المتبرع' : 'المورد'"
              [type]="receiptKind() === 'Purchase' ? 'Vendor' : undefined"
              [placeholder]="receiptKind() === 'Donation' ? 'ابحث عن متبرع…' : 'ابحث عن مورد…'"
              [search]="receiptKind() === 'Donation' ? searchNonVendors : searchSuppliers"
              [selectedLabel]="supplierLabel()"
              [value]="supplierId()"
              (valueChange)="supplierId.set($event)"
            />
          }
          @if (type() === 'StockIssue') {
            <ams-field
              label="صرف إلى"
              kind="select"
              hint="المطبخ يأخذ مواده بطلبات المواد من «التوريد والشراء»، لا بإذن صرف"
              [options]="issueToOptions"
              [value]="issueTo()"
              (valueChange)="issueTo.set($any($event))"
            />
            @if (issueTo() === 'Family') {
              <app-family-picker [value]="familyId()" (valueChange)="familyId.set($event)" />
            } @else {
              <ams-field label="السبب" placeholder="مثال: مستلزمات المكتب" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
            }
          }
          @if (type() === 'StockAdjustment') {
            <ams-field label="السبب" kind="select" [options]="reasonOptions" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
          }
        </div>
        <p class="qs-hint">تُكمَل البنود في صفحة المستند.</p>
      }
      @if (error(); as msg) {
        <p class="inline-error" role="alert">{{ msg }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .qs-hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
    .inline-error {
      margin: 0;
      color: var(--danger);
      font-size: 13px;
    }
  `,
})
export class DocumentQuickCreate {
  private readonly router = inject(Router);
  protected readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);

  readonly open = model(false);
  readonly type = input<DocType | null>(null);

  protected readonly title = computed(() => {
    const t = this.type();
    return t ? `${DOC_META[t].title} جديد` : 'مستند جديد';
  });
  protected readonly fields = computed(() => warehouseFields(this.type() ?? 'OpeningBalance'));

  protected readonly sourceId = signal('');
  protected readonly targetId = signal('');
  protected readonly receiptKind = signal<ReceiptKind>('Donation');
  protected readonly supplierId = signal<string | null>(null);
  protected readonly issueTo = signal<IssueTo>('Family');
  protected readonly familyId = signal<string | null>(null);
  protected readonly reason = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly kindOptions: readonly FieldOption[] = [
    { value: 'Donation', label: 'تبرع عيني' },
    { value: 'Purchase', label: 'شراء' },
  ];
  protected readonly issueToOptions: readonly FieldOption[] = [
    { value: 'Family', label: 'أسرة' },
    { value: 'Internal', label: 'استخدام داخلي' },
  ];
  protected readonly reasonOptions: readonly FieldOption[] = ADJUSTMENT_REASONS.map((r) => ({ value: r, label: r }));

  /** The caller's operable, active main warehouses (kitchen stores wait for the kitchen plan, WD3). */
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && w.canOperate && !w.isKitchenStore)
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );
  /** A transfer's target: every active main warehouse but the source; «يتطلب الاستلام» marks a two-step target. */
  protected readonly targetOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeWarehouses().values()]
      .filter((w) => w.id !== this.sourceId())
      .map((w) => ({ value: w.id, label: `${w.nameAr}${this.requiresReceiving(w.id) ? ' · يتطلب الاستلام' : ''}` })),
  );
  private requiresReceiving(id: string): boolean {
    return this.reference.warehouses().get(id)?.requireReceiving === true;
  }

  protected readonly searchSuppliers = this.reference.searchSuppliers;
  /** A donation accepts any non-vendor supplier (the API refuses a vendor as a donor). */
  protected readonly searchNonVendors: typeof this.reference.searchSuppliers = async (query) =>
    (await this.reference.searchSuppliers({ ...query, type: undefined })).filter((r) => r.supplierType !== 'Vendor');
  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  });

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const selected = this.scope.selectedWarehouseId();
        const options = this.warehouseOptions();
        const first = selected && options.some((o) => o.value === selected) ? selected : options.length === 1 ? options[0].value : '';
        const fields = this.fields();
        this.sourceId.set(fields.source ? first : '');
        this.targetId.set(fields.target && this.type() !== 'StockTransfer' ? first : '');
        this.receiptKind.set('Donation');
        this.supplierId.set(null);
        this.issueTo.set('Family');
        this.familyId.set(null);
        this.reason.set(this.type() === 'StockAdjustment' ? ADJUSTMENT_REASONS[0] : '');
        this.error.set(null);
      });
    });
  }

  protected setKind(kind: ReceiptKind): void {
    this.receiptKind.set(kind);
    this.supplierId.set(null);
  }

  protected go(): void {
    const type = this.type();
    if (!type || this.warehouseOptions().length === 0) return;
    const f = this.fields();
    if ((f.source && !this.sourceId()) || (f.target && !this.targetId())) {
      this.error.set('اختر المخزن.');
      return;
    }
    if (type === 'PurchaseReceipt' && !this.supplierId()) {
      this.error.set(this.receiptKind() === 'Donation' ? 'اختر المتبرع.' : 'اختر المورد.');
      return;
    }
    if (type === 'StockIssue' && this.issueTo() === 'Family' && !this.familyId()) {
      this.error.set('اختر الأسرة.');
      return;
    }
    if ((type === 'StockAdjustment' || (type === 'StockIssue' && this.issueTo() === 'Internal')) && !this.reason().trim()) {
      this.error.set('اكتب السبب.');
      return;
    }
    const query: Record<string, string> = { type, date: todayCairo() };
    if (f.source) query['sourceWarehouseId'] = this.sourceId();
    if (f.target) query['targetWarehouseId'] = this.targetId();
    if (type === 'PurchaseReceipt') {
      query['receiptKind'] = this.receiptKind();
      query['supplierId'] = this.supplierId()!;
    }
    if (type === 'StockIssue') {
      query['issueTo'] = this.issueTo();
      if (this.issueTo() === 'Family') query['familyId'] = this.familyId()!;
    }
    if (this.reason().trim()) query['reason'] = this.reason().trim();
    this.open.set(false);
    void this.router.navigate(['/inventory/documents/new'], { queryParams: query });
  }
}
