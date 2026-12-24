import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money as formatMoney, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { RecipeIngredientItem, RecipeVersionDetail } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';

const COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف' },
  { key: 'qty', label: 'الكمية' },
  { key: 'stockQty', label: 'بوحدة المخزون' },
  { key: 'perServing', label: 'للوجبة الواحدة' },
  { key: 'notes', label: 'ملاحظات' },
  { key: 'actions', label: '' },
];

/** MCS: shown only to a reader with `Kitchen.Costing.View` (the API sends the money as null otherwise). */
const COST_COLUMN: TableColumn = { key: 'cost', label: 'التكلفة للوجبة' };

interface IngredientForm {
  /** null = a new ingredient. */
  readonly id: string | null;
  readonly itemId: string | null;
  readonly itemLabel: string | null;
  readonly uomId: string;
  readonly qty: number | null;
  readonly notes: string;
}

interface HeaderForm {
  readonly nameAr: string;
  readonly mode: string;
  readonly yieldServings: number | null;
}

/**
 * KW1 (BRD §4.3 RC-1..RC-5): one recipe version (`/kitchen/recipe-versions/:id`). Its ingredients — an item or an item
 * template, a quantity in any unit that converts to the item's stock unit (the factor is frozen on the row; the API answers
 * the stock-unit and per-serving quantities). While not frozen, `Kitchen.Meals.Update` edits the header and the ingredients;
 * «اجعلها الحالية» (one current per meal), «تجميد» (manual freeze; a version used by a production line freezes itself) and
 * «نسخة جديدة منها» (RC-4: the way to change a frozen version). Delete through the kitchen delete dialog (kind `recipeVersion`).
 * Item search: the kitchen lookup (`Kitchen.Kitchens.View`), else the inventory items list (`Inventory.Products.View`); the
 * unit list of an item needs `Inventory.Products.View` or `Kitchen.Meals.View` (KW API follow-up).
 */
@Component({
  selector: 'app-kitchen-recipe-version-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsConfirmDialog,
    AmsDate,
    AmsDialog,
    AmsEntityPicker,
    AmsField,
    AmsIcon,
    AmsPill,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    @if (!recordId()) {
      <nav class="crumbs" aria-label="مسار التنقل">
        <a routerLink="/kitchen/production" [queryParams]="{ tab: 'meals' }">الوجبات والوصفات</a>
        <ams-icon name="chevronL" [size]="14" />
        @if (detail(); as d) {
          <a [routerLink]="['/kitchen/masters/meals', d.mealId]">{{ d.mealNameAr }}</a>
          <ams-icon name="chevronL" [size]="14" />
        }
        <span dir="auto">{{ version()?.code ?? 'وصفة' }}</span>
      </nav>
    }

    @if (loadError(); as msg) {
      <div class="missing" role="status" data-testid="kversion-missing">{{ msg }}</div>
    } @else if (!version()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else {
      @let v = version()!;
      <header class="head" data-testid="kversion-page">
        <div>
          <h1>
            <span class="code" dir="ltr">{{ v.code }}</span>
            <span>{{ v.nameAr }}</span>
            <span class="code">نسخة {{ v.version }}</span>
            @if (v.isCurrent) {
              <ams-pill variant="success">حالية</ams-pill>
            }
            @if (v.isFrozen) {
              <ams-pill variant="info">مجمّدة</ams-pill>
            }
          </h1>
          <p>
            {{ modeLabel(v.mode) }}
            @if (v.mode === 'PerBatch') {
              · حجم الدفعة {{ formatNumber(v.yieldServings) }} وجبة
            }
            @if (v.frozenAtUtc) {
              · جُمّدت في <ams-date [value]="v.frozenAtUtc" time />
            }
          </p>
        </div>
        <div class="head__actions">
          @if (canUpdate()) {
            @if (editable()) {
              <ams-button variant="secondary" data-testid="kversion-edit" (click)="openHeader()"
                >تعديل</ams-button
              >
            }
            @if (!v.isCurrent) {
              <ams-button
                variant="secondary"
                data-testid="kversion-activate"
                [disabled]="busy() || v.ingredientCount === 0"
                (click)="activate()"
                >اجعلها الحالية</ams-button
              >
            }
            @if (!v.isFrozen) {
              <ams-button
                variant="secondary"
                data-testid="kversion-freeze"
                [disabled]="busy() || v.ingredientCount === 0"
                (click)="freezeOpen.set(true)"
                >تجميد</ams-button
              >
            }
            <ams-button
              variant="primary"
              data-testid="kversion-copy"
              [disabled]="busy()"
              (click)="copy()"
              >نسخة جديدة منها</ams-button
            >
          }
          @if (canDelete()) {
            <ams-button variant="danger" data-testid="kversion-delete" (click)="del.start()"
              >حذف</ams-button
            >
          }
        </div>
      </header>

      @if (v.isFrozen) {
        <p class="warn">
          هذه النسخة مجمّدة ولا تتغير (البنود تحتفظ بالنسخة التي استخدمتها). لتغيير الوصفة أنشئ
          «نسخة جديدة منها».
        </p>
      } @else if (v.ingredientCount === 0) {
        <p class="note">أضف المكونات أولًا؛ لا تُفعَّل ولا تُجمَّد نسخة بلا مكونات.</p>
      }

      @if (canSeeCost() && ingredients().length > 0) {
        <p class="note cost-summary" data-testid="kversion-cost">
          تكلفة الوجبة الواحدة: <b>{{ moneyText(detail()?.costPerServing) }}</b>
          @if (v.mode === 'PerBatch') {
            · تكلفة الدفعة ({{ formatNumber(v.yieldServings) }}):
            <b>{{ moneyText(detail()?.costPerBatch) }}</b>
          }
          @if (detail()?.unpricedCount; as n) {
            · <ams-pill variant="warning">بلا سعر: {{ formatNumber(n) }}</ams-pill>
          }
        </p>
      }

      <ams-card heading="المكونات" [subheading]="ingredients().length + ''">
        @if (editable() && canUpdate()) {
          <div class="actions" style="margin-bottom: var(--s3)">
            <ams-button size="sm" data-testid="kingredient-new" (click)="openIngredient(null)"
              >+ مكوّن</ams-button
            >
          </div>
        }
        @if (ingredients().length === 0) {
          <p class="empty-note">لا توجد مكونات.</p>
        } @else {
          <ams-table
            [columns]="columns()"
            [rows]="ingredients()"
            [rowId]="rowId"
            [cellText]="cellText"
            [interactiveRows]="false"
            [customizable]="false"
          >
            <ng-template amsCellTemplate="item" let-row>
              {{ itemName(row) }}
              @if (row.isTemplate) {
                <ams-pill variant="neutral">قالب</ams-pill>
              }
            </ng-template>
            <ng-template amsCellTemplate="actions" let-row>
              @if (editable() && canUpdate()) {
                <span class="actions">
                  <ams-button variant="ghost" size="sm" (click)="openIngredient(row)"
                    >تعديل</ams-button
                  >
                  <ams-button variant="ghost" size="sm" (click)="askRemove(row)">إزالة</ams-button>
                </span>
              }
            </ng-template>
          </ams-table>
        }
      </ams-card>

      <app-kitchen-delete-dialog
        #del
        kind="recipeVersion"
        [id]="v.id"
        [label]="'الوصفة ' + v.code"
        (deleted)="afterDelete()"
      />
    }

    <ams-dialog
      [(open)]="ingredientOpen"
      [title]="iForm().id ? 'تعديل المكوّن' : 'مكوّن جديد'"
      size="md"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kingredient-form"
      (saved)="saveIngredient()"
    >
      <div class="form">
        @if (iForm().id) {
          <p>
            <b>{{ iForm().itemLabel }}</b>
          </p>
        } @else {
          <ams-entity-picker
            label="الصنف"
            hint="صنف أو قالب صنف (أي أرز)"
            [options]="itemOptions()"
            [loading]="searching()"
            [value]="iForm().itemId"
            [selectedLabel]="iForm().itemLabel"
            (valueChange)="pickItem($any($event))"
            (cleared)="pickItem(null)"
            (searchChanged)="searchItems($event)"
          />
        }
        <div class="formgrid">
          <ams-field
            label="الكمية"
            kind="number"
            [step]="0.000001"
            [minValue]="0"
            [value]="$any(iForm().qty)"
            (valueChange)="patchI({ qty: $any($event) })"
          />
          @if (canReadUnits()) {
            <ams-field
              label="الوحدة"
              kind="select"
              [optional]="true"
              emptyLabel="وحدة المخزون"
              [options]="unitOptions()"
              [value]="iForm().uomId"
              (valueChange)="patchI({ uomId: $any($event) ?? '' })"
            />
          } @else {
            <ams-field
              label="الوحدة"
              [disabled]="true"
              [value]="stockUnitText()"
              hint="تُحسب بوحدة مخزون الصنف"
            />
          }
        </div>
        <ams-field
          label="ملاحظات"
          [value]="iForm().notes"
          (valueChange)="patchI({ notes: $any($event) ?? '' })"
        />
        <p class="note">{{ modeHint() }}</p>
        @if (formError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>

    <ams-dialog
      [(open)]="headerOpen"
      title="تعديل الوصفة"
      size="sm"
      saveLabel="حفظ"
      [busy]="busy()"
      testId="kversion-header"
      (saved)="saveHeader()"
    >
      <div class="form">
        <ams-field
          label="اسم الوصفة"
          [value]="hForm().nameAr"
          (valueChange)="patchH({ nameAr: $any($event) ?? '' })"
        />
        <ams-field
          label="النوع"
          kind="select"
          [options]="modeOptions"
          [value]="hForm().mode"
          (valueChange)="patchH({ mode: $any($event) ?? 'PerMeal' })"
        />
        @if (hForm().mode === 'PerBatch') {
          <ams-field
            label="حجم الدفعة (حصص)"
            kind="number"
            [step]="1"
            [minValue]="1"
            [value]="$any(hForm().yieldServings)"
            (valueChange)="patchH({ yieldServings: $any($event) })"
          />
        }
        @if (formError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>

    <ams-confirm-dialog
      [(open)]="freezeOpen"
      title="تجميد النسخة"
      description="بعد التجميد لا تتغير هذه النسخة؛ أي تعديل لاحق يكون بنسخة جديدة منها."
      confirmLabel="تجميد"
      [busy]="busy()"
      (confirmed)="freeze()"
    />
    <ams-confirm-dialog
      [(open)]="removeOpen"
      title="إزالة المكوّن"
      [description]="
        'تُزال «' +
        (removing() ? itemName(removing()!) : '') +
        '» من هذه النسخة (مسودة لم تُستخدم بعد).'
      "
      confirmLabel="إزالة"
      [busy]="busy()"
      (confirmed)="remove()"
    />
  `,
})
export class RecipeVersionPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(KitchenMastersApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly items = inject(ItemsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly formatNumber = formatNumber;
  protected readonly canSeeCost = computed(() =>
    this.permissions.has(KitchenPermissions.Costing.View),
  );
  protected readonly columns = computed<readonly TableColumn[]>(() =>
    this.canSeeCost() ? [...COLUMNS.slice(0, 4), COST_COLUMN, ...COLUMNS.slice(4)] : COLUMNS,
  );
  protected readonly modeOptions = enumOptions('recipeMode');

  protected readonly canUpdate = computed(() =>
    this.permissions.has(KitchenPermissions.Meals.Update),
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'recipeVersion'),
  );
  // KW (API follow-up): an item's units are readable with `Kitchen.Meals.View` too (`GET /api/inventory/items/{id}/uoms`).
  protected readonly canReadUnits = computed(() =>
    this.permissions.hasAny([InventoryPermissions.Products.View, KitchenPermissions.Meals.View]),
  );

  /** Recipes A: set when the version is shown inside its meal's version tabs (no crumbs, no navigation away). */
  readonly recordId = input<string | null>(null);
  /** Inside the meal: a copy was made (its id), or the version changed / was deleted (null) - the meal reloads. */
  readonly changed = output<string | null>();
  private readonly routeId = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('id') ?? '',
  });
  private readonly id = computed(() => this.recordId() ?? this.routeId());
  private readonly res = safeRxResource({
    params: () => ({ id: this.id() }),
    stream: ({ params }) => this.api.version(params.id),
  });
  protected readonly detail = computed<RecipeVersionDetail | null>(() => this.res.value() ?? null);
  protected readonly version = computed(() => this.detail()?.version ?? null);
  protected readonly ingredients = computed<readonly RecipeIngredientItem[]>(
    () => this.detail()?.ingredients ?? [],
  );
  protected readonly editable = computed(() => this.version()?.isFrozen === false);
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status)
      ? 'الوصفة غير موجودة أو خارج صلاحياتك.'
      : 'تعذّر تحميل الوصفة.';
  });

  constructor() {
    // R1: the stock-unit names come from the item reference (the API sends the item's name, not its unit's).
    effect(() => {
      const ids = this.ingredients().map((i) => i.itemId);
      if (ids.length) untracked(() => this.reference.resolveItems(ids));
    });
  }

  protected moneyText(value: number | null | undefined): string {
    return value === null || value === undefined ? '—' : formatMoney(value);
  }

  protected modeLabel(mode: string): string {
    return enumLabel('recipeMode', mode);
  }

  protected itemName(row: RecipeIngredientItem): string {
    return row.itemNameAr ?? this.reference.items().get(row.itemId)?.nameAr ?? '—';
  }

  private stockUnitName(itemId: string): string {
    return this.reference.items().get(itemId)?.unitNameAr || '';
  }

  /** The line's own unit: the global unit list when readable, else the stock unit when the factor is 1. */
  private lineUnitName(row: RecipeIngredientItem): string {
    const unit = this.reference.units().get(row.uomId)?.nameAr;
    if (unit) return unit;
    return row.conversionFactor === 1 ? this.stockUnitName(row.itemId) : '';
  }

  protected readonly rowId = (row: RecipeIngredientItem) => row.id;
  protected readonly cellText = (row: RecipeIngredientItem, key: string): string => {
    const stockUnit = this.stockUnitName(row.itemId);
    switch (key) {
      case 'item':
        return this.itemName(row);
      case 'qty':
        return `${formatNumber(row.qty)} ${this.lineUnitName(row)}`.trim();
      case 'stockQty':
        return `${formatNumber(row.stockQty)} ${stockUnit}`.trim();
      case 'perServing':
        return `${formatNumber(row.perServingStockQty)} ${stockUnit}`.trim();
      case 'cost':
        return row.costPerServing === null
          ? 'بلا سعر'
          : `${this.moneyText(row.costPerServing)} (${enumLabel('kitchenPriceSource', row.priceSource)})`;
      case 'notes':
        return row.notes || '—';
      default:
        return '';
    }
  };

  protected readonly modeHint = computed(() => {
    const v = this.version();
    if (!v) return '';
    return v.mode === 'PerBatch'
      ? `الكمية لدفعة واحدة (${formatNumber(v.yieldServings)} وجبة)؛ الاحتياج = الكمية ÷ ${formatNumber(v.yieldServings)} × عدد الوجبات (الوحدة غير القابلة للكسر تُقرَّب لأعلى).`
      : 'الكمية لوجبة واحدة؛ الاحتياج = الكمية × عدد الوجبات.';
  });

  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);

  // ─── ingredient form ───
  protected readonly ingredientOpen = signal(false);
  protected readonly iForm = signal<IngredientForm>({
    id: null,
    itemId: null,
    itemLabel: null,
    uomId: '',
    qty: null,
    notes: '',
  });
  protected readonly itemOptions = signal<readonly EntityPickerOption[]>([]);
  private readonly pickedStockUnit = signal('');
  protected readonly searching = signal(false);
  private searchSeq = 0;
  protected readonly itemUoms = signal<readonly ResolvableUom[]>([]);

  protected readonly unitOptions = computed<readonly FieldOption[]>(() =>
    this.itemUoms()
      .filter((u) => u.source !== 'Stock')
      .map((u) => ({
        value: u.uomId,
        label: `${u.nameAr} (= ${formatNumber(u.factor)} من وحدة المخزون)`,
      })),
  );
  protected readonly stockUnitText = computed(() => {
    const id = this.iForm().itemId;
    return (id ? this.stockUnitName(id) : '') || this.pickedStockUnit() || 'وحدة المخزون';
  });

  protected patchI(p: Partial<IngredientForm>): void {
    this.iForm.update((f) => ({ ...f, ...p }));
  }

  protected openIngredient(row: RecipeIngredientItem | null): void {
    this.formError.set(null);
    this.itemOptions.set([]);
    this.itemUoms.set([]);
    this.pickedStockUnit.set('');
    if (row) {
      const stock =
        this.reference.items().get(row.itemId)?.stockUomId ??
        this.lastStockUoms.get(row.itemId) ??
        undefined;
      this.iForm.set({
        id: row.id,
        itemId: row.itemId,
        itemLabel: this.itemName(row),
        uomId: row.uomId === stock || (!stock && row.conversionFactor === 1) ? '' : row.uomId,
        qty: row.qty,
        notes: row.notes ?? '',
      });
      this.loadUoms(row.itemId);
    } else {
      this.iForm.set({ id: null, itemId: null, itemLabel: null, uomId: '', qty: null, notes: '' });
    }
    this.ingredientOpen.set(true);
  }

  protected async searchItems(text: string): Promise<void> {
    const seq = ++this.searchSeq;
    this.searching.set(true);
    try {
      let options: EntityPickerOption[];
      if (this.permissions.has(KitchenPermissions.Meals.View)) {
        const rows = await firstValueFrom(this.lookups.searchProducts(text));
        options = rows
          .filter((r) => r.isActive && !r.isTemplate)
          .map((r) => ({ id: r.id, label: `${r.nameAr} (${r.unitNameAr})` }));
        this.lastUnits = new Map(rows.map((r) => [r.id, r.unitNameAr]));
        this.lastStockUoms = new Map(rows.map((r) => [r.id, r.stockUomId ?? null]));
      } else {
        const res = await firstValueFrom(this.items.list({ search: text, page: 0, pageSize: 20 }));
        options = (res.body ?? []).map((r) => ({
          id: r.id,
          label: r.kind === 'Template' ? `${r.nameAr} (قالب)` : r.nameAr,
        }));
      }
      if (seq === this.searchSeq) this.itemOptions.set(options);
    } catch {
      if (seq === this.searchSeq) this.itemOptions.set([]);
    } finally {
      if (seq === this.searchSeq) this.searching.set(false);
    }
  }
  /** KW: stock unit ids from the kitchen lookup (callers without the inventory item list). */
  private lastStockUoms = new Map<string, string | null>();
  private lastUnits = new Map<string, string>();

  protected pickItem(id: string | null): void {
    const label = id ? (this.itemOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.patchI({ itemId: id, itemLabel: label, uomId: '' });
    this.pickedStockUnit.set(id ? (this.lastUnits.get(id) ?? '') : '');
    this.itemUoms.set([]);
    if (id) this.loadUoms(id);
  }

  private loadUoms(itemId: string): void {
    if (!this.canReadUnits()) return;
    this.items.uoms(itemId).subscribe({
      next: (rows) => {
        if (this.iForm().itemId === itemId) this.itemUoms.set(rows);
      },
      error: () => this.itemUoms.set([]),
    });
  }

  protected async saveIngredient(): Promise<void> {
    const v = this.version();
    const f = this.iForm();
    if (!v) return;
    if (!f.itemId) {
      this.formError.set('اختر الصنف.');
      return;
    }
    if (!f.qty || f.qty <= 0) {
      this.formError.set('الكمية أكبر من صفر.');
      return;
    }
    const body = { uomId: f.uomId || null, qty: f.qty, notes: f.notes.trim() || null };
    await this.run(
      () =>
        f.id
          ? this.api.updateIngredient(v.id, f.id, body)
          : this.api.addIngredient(v.id, { itemId: f.itemId!, ...body }),
      f.id ? 'حُفظ المكوّن.' : 'أُضيف المكوّن.',
      () => this.ingredientOpen.set(false),
    );
  }

  // ─── remove ───
  protected readonly removeOpen = signal(false);
  protected readonly removing = signal<RecipeIngredientItem | null>(null);

  protected askRemove(row: RecipeIngredientItem): void {
    this.removing.set(row);
    this.removeOpen.set(true);
  }

  protected async remove(): Promise<void> {
    const v = this.version();
    const row = this.removing();
    if (!v || !row) return;
    await this.run(
      () => this.api.removeIngredient(v.id, row.id),
      'أُزيل المكوّن.',
      () => this.removeOpen.set(false),
      true,
    );
    this.removeOpen.set(false);
  }

  // ─── header ───
  protected readonly headerOpen = signal(false);
  protected readonly hForm = signal<HeaderForm>({
    nameAr: '',
    mode: 'PerMeal',
    yieldServings: null,
  });

  protected patchH(p: Partial<HeaderForm>): void {
    this.hForm.update((f) => ({ ...f, ...p }));
  }

  protected openHeader(): void {
    const v = this.version();
    if (!v) return;
    this.hForm.set({
      nameAr: v.nameAr,
      mode: v.mode,
      yieldServings: v.mode === 'PerBatch' ? v.yieldServings : null,
    });
    this.formError.set(null);
    this.headerOpen.set(true);
  }

  protected async saveHeader(): Promise<void> {
    const v = this.version();
    const f = this.hForm();
    if (!v) return;
    if (!f.nameAr.trim()) {
      this.formError.set('اسم الوصفة مطلوب.');
      return;
    }
    const perBatch = f.mode === 'PerBatch';
    if (
      perBatch &&
      (!f.yieldServings || !Number.isInteger(f.yieldServings) || f.yieldServings < 1)
    ) {
      this.formError.set('حجم الدفعة عدد صحيح أكبر من صفر.');
      return;
    }
    await this.run(
      () =>
        this.api.updateVersion(v.id, {
          nameAr: f.nameAr.trim(),
          mode: f.mode,
          yieldServings: perBatch ? f.yieldServings! : 1,
        }),
      'حُفظت الوصفة.',
      () => this.headerOpen.set(false),
    );
  }

  // ─── activate / freeze / copy ───
  protected readonly freezeOpen = signal(false);

  protected async activate(): Promise<void> {
    const v = this.version();
    if (v)
      await this.run(
        () => this.api.activateVersion(v.id),
        'صارت هذه النسخة الحالية.',
        () => undefined,
        true,
      );
  }

  protected async freeze(): Promise<void> {
    const v = this.version();
    if (v)
      await this.run(
        () => this.api.freezeVersion(v.id),
        'جُمّدت النسخة.',
        () => this.freezeOpen.set(false),
        true,
      );
    this.freezeOpen.set(false);
  }

  protected async copy(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true);
    try {
      const { id } = await firstValueFrom(
        this.api.createVersion(d.mealId, {
          nameAr: d.version.nameAr,
          mode: d.version.mode,
          yieldServings: d.version.yieldServings,
          copyFromVersionId: d.version.id,
        }),
      );
      this.toast.show('أُنشئت نسخة جديدة قابلة للتعديل.', 'success');
      if (this.recordId()) this.changed.emit(id);
      else void this.router.navigate(['/kitchen/recipe-versions', id]);
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  protected afterDelete(): void {
    if (this.recordId()) {
      this.changed.emit(null);
      return;
    }
    const d = this.detail();
    void this.router.navigate(d ? ['/kitchen/masters/meals', d.mealId] : ['/kitchen/production'], {
      queryParams: { tab: 'meals' },
    });
  }

  private async run(
    call: () => Observable<unknown>,
    ok: string,
    done: () => void,
    toastError = false,
  ): Promise<void> {
    this.busy.set(true);
    this.formError.set(null);
    try {
      await firstValueFrom(call());
      this.toast.show(ok, 'success');
      done();
      this.res.reload();
      if (this.recordId()) this.changed.emit(this.id());
    } catch (e) {
      if (toastError) this.toast.show(this.text(e), 'danger');
      else this.formError.set(this.text(e));
    } finally {
      this.busy.set(false);
    }
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
