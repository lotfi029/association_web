import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked, type WritableSignal } from '@angular/core';
import { firstValueFrom, type Observable, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemDetail, ItemSummary, ResolvableUom, UomConversionTest } from '@data/inventory/models/item.model';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { countAr } from '@util/date';
import { ITEM_KIND_LABELS, UOM_SOURCE_LABELS } from '../item-rules';

interface DataForm {
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly description: string;
}
const formOf = (it: ItemSummary): DataForm => ({ nameAr: it.nameAr, itemGroupId: it.itemGroupId, stockUomId: it.stockUomId, description: it.description ?? '' });

/**
 * «البيانات» of an item: its data, attributes, units and «حد الطلب» of each warehouse, in the forms the item's page had before
 * association_docs#235 (association_docs#236 gives them windows of their own). Each part is changed by its own permission; without it the
 * same facts are only read. The stock unit is locked once stock moved, an attribute while a variant uses it.
 */
@Component({
  selector: 'app-item-data',
  imports: [AmsButton, AmsConversionPair, AmsField, AmsLoadError, AmsLoading],
  template: `
    @let it = detail().item;
    <section data-testid="item-data">
      <h2 class="section-h">البيانات</h2>
      @if (canEdit()) {
        <div class="fields">
          <ams-field label="الاسم" data-testid="item-edit-name" [value]="form().nameAr" (valueChange)="patch({ nameAr: $event ?? '' })" />
          <ams-field label="القسم" kind="select" [options]="groupOptions()" [value]="form().itemGroupId" (valueChange)="patch({ itemGroupId: $event ?? '' })" />
          <ams-field
            label="وحدة المخزون"
            kind="select"
            data-testid="item-edit-uom"
            [disabled]="detail().uomLocked"
            [hint]="detail().uomLocked ? 'لا تتغير بعد وجود حركة مخزون على الصنف.' : 'لا تتغير وفي الصنف مستند مسودة أو في الطريق، أو أمر شراء مفتوح.'"
            [options]="unitOptions()"
            [value]="form().stockUomId"
            (valueChange)="patch({ stockUomId: $event ?? '' })"
          />
          <ams-field class="wide" label="الوصف" [value]="form().description" (valueChange)="patch({ description: $event ?? '' })" />
        </div>
      }
      <dl class="values">
        @if (!canEdit()) {
          <dt>القسم</dt>
          <dd>{{ reference.categoryPath(it.itemGroupId) }}</dd>
          <dt>وحدة المخزون</dt>
          <dd>{{ unitName(it.stockUomId) }}</dd>
          <dt>الوصف</dt>
          <dd>{{ it.description || '—' }}</dd>
        }
        <dt>النوع</dt>
        <dd>{{ kindLabels[it.kind] }}</dd>
        @if (it.isLendable && it.defaultLoanDays) {
          <dt>مدة الإعارة المعتادة</dt>
          <dd>{{ days(it.defaultLoanDays) }}</dd>
        }
        @for (v of detail().variantValues; track v.attributeId) {
          <dt>{{ v.attributeNameAr }}</dt>
          <dd>{{ v.value }}</dd>
        }
      </dl>
      @if (canEdit()) {
        <div class="actions">
          <ams-button data-testid="item-save" [disabled]="busy() || !dirty()" (click)="saveData()">حفظ</ams-button>
        </div>
      }
      @if (dataError(); as e) {
        <p class="refusal" role="alert" data-testid="item-error">{{ e }}</p>
      }
    </section>

    @if (it.kind !== 'Variant') {
      <section data-testid="item-attributes">
        <h2 class="section-h">السمات</h2>
        @if (detail().templateAttributes.length) {
          <ul class="list">
            @for (a of detail().templateAttributes; track a.attributeId) {
              <li>
                <span>{{ a.nameAr }}{{ a.isUnit ? ' (وحدة قياس)' : '' }}</span>
                @if (canEdit()) {
                  @if (a.inUse) {
                    <span class="muted">تستخدمها متغيرات</span>
                  } @else {
                    <ams-button variant="ghost" [disabled]="busy()" (click)="removeAttribute(a.attributeId)">إزالة</ams-button>
                  }
                }
              </li>
            }
          </ul>
        } @else {
          <p class="muted">لا سمات على هذا الصنف. السمة مثل المقاس أو الماركة، وبها يصبح للصنف متغيرات؛ رصيده ومستنداته لا تتغير.</p>
        }
        @if (canEdit()) {
          <div class="fields">
            <ams-field label="إضافة سمة" kind="select" data-testid="item-attribute-add" [options]="addableAttributes()" [value]="newAttributeId()" (valueChange)="newAttributeId.set($event ?? '')" />
            <div class="actions"><ams-button [disabled]="busy() || !newAttributeId()" (click)="addAttribute()">إضافة</ams-button></div>
          </div>
        }
        @if (attributeError(); as e) {
          <p class="refusal" role="alert">{{ e }}</p>
        }
      </section>
    }

    <section data-testid="item-uoms">
      <h2 class="section-h">الوحدات المسموحة في المستندات</h2>
      <ul class="list">
        @for (u of detail().uoms; track u.uomId) {
          <li>
            <ams-conversion-pair [fromName]="u.nameAr" [toQty]="u.factor" [toName]="unitName(it.stockUomId)" [format]="number" />
            <span class="actions">
              <span class="muted">{{ sourceLabels[u.source] }}</span>
              @if (u.source === 'Item' && canEdit()) {
                <ams-button variant="ghost" [disabled]="busy()" (click)="removeUom(u)">إزالة</ams-button>
              }
            </span>
          </li>
        }
      </ul>
      @if (canEdit()) {
        <div class="fields">
          <ams-field label="وحدة خاصة بالصنف" kind="select" data-testid="item-uom-add" [options]="addableUnits()" [value]="newUomId()" (valueChange)="newUomId.set($event ?? '')" />
          <ams-field label="كم وحدة مخزون فيها" kind="number" [step]="0.0001" [minValue]="0" [value]="newFactor()" (valueChange)="newFactor.set($event)" />
          <div class="actions"><ams-button [disabled]="busy()" (click)="addUom()">إضافة</ams-button></div>
        </div>
      }
      @if (uomError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>

    <section data-testid="item-uom-test">
      <h2 class="section-h">جرّب التحويل</h2>
      <div class="fields">
        <ams-field label="الوحدة" kind="select" [options]="testUnits()" [value]="testUomId()" (valueChange)="testUomId.set($event ?? '')" />
        <ams-field label="الكمية" kind="number" [step]="0.001" [minValue]="0" [value]="testQty()" (valueChange)="testQty.set($event)" />
        <div class="actions"><ams-button [disabled]="!testUomId()" (click)="runTest()">احسب</ams-button></div>
      </div>
      @if (testResult(); as r) {
        <div data-testid="item-uom-test-result">
          <ams-conversion-pair [fromQty]="r.qty ?? 1" [fromName]="unitName(r.uomId)" [toQty]="r.stockQty ?? r.factor" [toName]="unitName(r.stockUomId)" [format]="number" />
        </div>
      }
      @if (testError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>

    <section data-testid="item-reorder">
      <h2 class="section-h">حد الطلب</h2>
      <p class="muted">يظهر الصنف في «تحت حد الطلب» عندما يقل رصيده في المخزن عن هذا الحد ({{ unitName(it.stockUomId) }}).</p>
      @if (levelsRes.error()) {
        <ams-load-error message="تعذّر تحميل حد الطلب." [compact]="true" (retried)="levelsRes.reload()" />
      } @else if (!levelsRes.hasValue()) {
        <ams-loading [compact]="true" />
      } @else {
        <ul class="list">
          @for (r of levelRows(); track r.warehouseId) {
            <li [attr.data-warehouse-id]="r.warehouseId">
              <span>{{ r.name }}</span>
              @if (canSetLevels()) {
                <span class="actions">
                  <ams-field kind="number" [aria-label]="'حد الطلب في ' + r.name" [step]="0.001" [minValue]="0" [value]="levelValue(r.warehouseId, r.saved)" (valueChange)="setLevel(r.warehouseId, $event)" />
                  <ams-button [disabled]="busy() || !levelDraft().has(r.warehouseId)" (click)="saveLevel(r.warehouseId)">حفظ</ams-button>
                </span>
              } @else {
                <span>{{ number(r.saved) }}</span>
              }
            </li>
          } @empty {
            <li class="muted">لا توجد مخازن نشطة.</li>
          }
        </ul>
      }
      @if (levelError(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>
  `,
  styleUrl: './item-parts.scss',
})
export class ItemData {
  private readonly api = inject(ItemsApiService);
  private readonly attributesApi = inject(ItemAttributesApiService);
  private readonly uomsApi = inject(UomsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);

  readonly detail = input.required<ItemDetail>();
  /** Something was tried: the item is read again. */
  readonly changed = output<void>();

  protected readonly number = number;
  protected readonly kindLabels = ITEM_KIND_LABELS;
  protected readonly sourceLabels = UOM_SOURCE_LABELS;
  protected readonly days = (n: number): string => countAr(n, 'يوم واحد', 'يومان', 'أيام', 'يومًا');
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Products.Update));
  protected readonly canSetLevels = computed(() => this.permissions.has(InventoryPermissions.Products.SetStockLevel));
  private readonly id = computed(() => this.detail().item.id);

  protected unitName(id: string | null | undefined): string {
    return id ? (this.reference.units().get(id)?.nameAr ?? '—') : '—';
  }

  constructor() {
    // The item was read again: what is typed and still differs stays; another item starts afresh.
    let before: ItemSummary | null = null;
    effect(() => {
      const it = this.detail().item;
      untracked(() => {
        const [was, f] = [before && formOf(before), this.form()];
        const typed = before?.id === it.id && was && JSON.stringify(f) !== JSON.stringify(was);
        if (!typed) this.form.set(formOf(it));
        if (before?.id !== it.id) {
          this.levelDraft.set(new Map());
          this.testResult.set(null);
          for (const e of [this.dataError, this.attributeError, this.uomError, this.levelError, this.testError]) e.set(null);
        }
        before = it;
      });
    });
  }

  protected readonly busy = signal(false);
  /** Runs one call and says whether it went through; the refusal stands under the part it is about. */
  private async run(error: WritableSignal<string | null>, call: Observable<unknown>, done: string): Promise<boolean> {
    this.busy.set(true);
    error.set(null);
    try {
      await firstValueFrom(call);
      this.toast.show(done, 'success');
      return true;
    } catch (e) {
      error.set(this.text(e));
      return false;
    } finally {
      this.busy.set(false);
      this.changed.emit();
    }
  }
  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.';
  }

  // ─── the data ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly form = signal<DataForm>({ nameAr: '', itemGroupId: '', stockUomId: '', description: '' });
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(formOf(this.detail().item)));
  protected readonly dataError = signal<string | null>(null);
  protected readonly groupOptions = computed<readonly FieldOption[]>(() => this.withCurrent(this.reference.categoryOptions(), this.detail().item.itemGroupId, (id) => this.reference.categoryPath(id)));
  protected readonly unitOptions = computed<readonly FieldOption[]>(() => this.withCurrent(this.activeUnits(), this.detail().item.stockUomId, (id) => this.unitName(id)));
  private readonly activeUnits = computed<readonly FieldOption[]>(() => [...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })));

  /** A stopped group or unit stays only on the item that has it. */
  private withCurrent(options: readonly FieldOption[], id: string, name: (id: string) => string): readonly FieldOption[] {
    return options.some((o) => o.value === id) ? options : [{ value: id, label: name(id) }, ...options];
  }

  protected patch(change: Partial<DataForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }
  protected async saveData(): Promise<void> {
    const f = this.form();
    const nameAr = f.nameAr.trim();
    if (!nameAr) return this.dataError.set('اكتب اسم الصنف.');
    const request = { nameAr, itemGroupId: f.itemGroupId, stockUomId: f.stockUomId, description: f.description.trim() || null };
    await this.run(this.dataError, this.api.update(this.id(), request), 'حُفظت بيانات الصنف.');
  }

  // ─── the attributes ──────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly attributesRes = safeRxResource({
    params: () => (this.canEdit() && this.detail().item.kind !== 'Variant' ? true : undefined),
    stream: ({ params }) => (params ? this.attributesApi.list() : of([])),
  });
  protected readonly newAttributeId = signal('');
  protected readonly attributeError = signal<string | null>(null);
  protected readonly addableAttributes = computed<readonly FieldOption[]>(() => {
    const taken = new Set(this.detail().templateAttributes.map((a) => a.attributeId));
    return [
      { value: '', label: 'اختر سمة' },
      ...(this.attributesRes.value() ?? []).filter((a) => a.isActive && !taken.has(a.id)).map((a) => ({ value: a.id, label: a.isUnit ? `${a.nameAr} (وحدة قياس)` : a.nameAr })),
    ];
  });
  protected async addAttribute(): Promise<void> {
    if (await this.run(this.attributeError, this.api.addAttribute(this.id(), this.newAttributeId()), 'أُضيفت السمة للصنف.')) this.newAttributeId.set('');
  }
  protected async removeAttribute(attributeId: string): Promise<void> {
    await this.run(this.attributeError, this.api.removeAttribute(this.id(), attributeId), 'أُزيلت السمة من الصنف.');
  }

  // ─── the units ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly uomError = signal<string | null>(null);
  protected readonly newUomId = signal('');
  protected readonly newFactor = signal<number | null>(null);
  protected readonly addableUnits = computed<readonly FieldOption[]>(() => {
    const taken = new Set(this.detail().uoms.filter((u) => u.source === 'Stock' || u.source === 'Item').map((u) => u.uomId));
    return [{ value: '', label: 'اختر وحدة' }, ...this.activeUnits().filter((u) => !taken.has(u.value))];
  });
  protected async addUom(): Promise<void> {
    const factor = this.newFactor();
    if (!this.newUomId() || !factor || factor <= 0) return this.uomError.set('اختر الوحدة، واكتب عددًا أكبر من صفر.');
    if (!(await this.run(this.uomError, this.api.addUom(this.id(), this.newUomId(), factor), 'أُضيفت الوحدة للصنف.'))) return;
    this.newUomId.set('');
    this.newFactor.set(null);
  }
  protected async removeUom(u: ResolvableUom): Promise<void> {
    await this.run(this.uomError, this.api.removeUom(this.id(), u.uomId), 'أُزيلت الوحدة من الصنف.');
  }

  protected readonly testUomId = signal('');
  protected readonly testQty = signal<number | null>(1);
  protected readonly testResult = signal<UomConversionTest | null>(null);
  protected readonly testError = signal<string | null>(null);
  protected readonly testUnits = computed<readonly FieldOption[]>(() => [{ value: '', label: 'اختر وحدة' }, ...this.activeUnits()]);
  protected async runTest(): Promise<void> {
    this.testError.set(null);
    this.testResult.set(null);
    try {
      this.testResult.set(await firstValueFrom(this.uomsApi.test(this.id(), this.testUomId(), this.testQty() ?? undefined)));
    } catch (e) {
      this.testError.set(this.text(e));
    }
  }

  // ─── «حد الطلب» ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly levelsRes = safeRxResource({ params: () => this.id(), stream: ({ params }) => this.api.reorderLevels(params) });
  protected readonly levelDraft = signal<ReadonlyMap<string, number | null>>(new Map());
  protected readonly levelRows = computed(() => {
    const saved = new Map((this.levelsRes.value() ?? []).map((l) => [l.warehouseId, l.minQty]));
    return [...new Set([...this.reference.activeWarehouses().keys(), ...saved.keys()])].map((id) => ({
      warehouseId: id, name: this.reference.warehouses().get(id)?.nameAr ?? '—', saved: saved.get(id) ?? null,
    }));
  });
  protected readonly levelError = signal<string | null>(null);
  protected levelValue(warehouseId: string, saved: number | null): number | null {
    return this.levelDraft().has(warehouseId) ? (this.levelDraft().get(warehouseId) ?? null) : saved;
  }
  protected setLevel(warehouseId: string, value: number | null): void {
    this.levelDraft.update((m) => new Map(m).set(warehouseId, value));
  }
  protected async saveLevel(warehouseId: string): Promise<void> {
    const value = this.levelDraft().get(warehouseId) ?? null;
    if (value === null || value < 0) return this.levelError.set('اكتب حد طلب صفرًا أو أكبر.');
    if (!(await this.run(this.levelError, this.api.setReorderLevel(this.id(), warehouseId, value), 'حُفظ حد الطلب.'))) return;
    this.levelsRes.reload();
    this.levelDraft.update((m) => new Map([...m].filter(([id]) => id !== warehouseId)));
  }
}
