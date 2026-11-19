import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
  type WritableSignal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type {
  ItemDetail,
  ResolvableUom,
  UomConversionTest,
} from '@data/inventory/models/item.model';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import { UomsApiService } from '@data/inventory/uoms-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConnectionsGrid, ConnectionColumn, ConnectionRow } from '@ui/connections-grid/connections-grid';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented, SegmentOption } from '@ui/segmented/segmented';
import { AmsStockLevels } from '@ui/stock-levels/stock-levels';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { ITEM_KIND_LABELS, UOM_SOURCE_LABELS } from '../item-rules';
import { VariantsDialog } from '../variants/variants-dialog';
import { ItemLending } from './item-lending';

type Section = 'data' | 'uoms' | 'reorder' | 'balance' | 'lending' | 'links';

interface DataForm {
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly description: string;
}

/**
 * INV3-W3: one item (`/inventory/items/:id`, `GET /api/inventory/items/{id}`) - the prototype's item dialog as a page.
 * «البيانات» (edit, the stock unit locked once stock moved, active; ITEM-ATTR: «السمات» - attributes added at any time, the
 * lending flag chosen at create only), «الوحدات» (the units a line may use and
 * where their factor comes from; item units; «جرّب التحويل»), «حد الطلب» (per warehouse), «الرصيد» (AF-10, per warehouse;
 * `Reports.View` or `Stock.View`) and «العُهدة» (a lending item with `Lending.View`; W4, `item-lending`). The section
 * follows `?section=` so a link can open it (the old «سجل إعارات الصنف» report lands on `section=lending`). Every refusal shows the server's text; a
 * 404 reads «الصنف غير موجود أو خارج صلاحياتك».
 */
@Component({
  selector: 'app-item-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsCard,
    AmsField,
    AmsIcon,
    AmsPill,
    AmsSegmented,
    VariantsDialog,
    ItemLending, AmsConnectionsGrid, AmsStockLevels, AmsConversionPair],
  templateUrl: './item-page.html',
  styleUrl: './item-page.scss',
})
export class ItemPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ItemsApiService);
  private readonly attributesApi = inject(ItemAttributesApiService);
  private readonly uomsApi = inject(UomsApiService);
  private readonly reports = inject(StockReportsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  protected readonly P = InventoryPermissions;
  protected readonly formatNumber = formatNumber;
  protected readonly money = money;
  protected readonly kindLabels = ITEM_KIND_LABELS;
  protected readonly sourceLabels = UOM_SOURCE_LABELS;

  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id') ?? '')), {
    initialValue: this.route.snapshot.paramMap.get('id') ?? '',
  });
  private readonly tick = signal(0);
  private readonly res = safeRxResource({
    params: () => ({ id: this.id(), t: this.tick() }),
    stream: ({ params }) => this.api.get(params.id),
  });
  protected readonly detail = computed<ItemDetail | null>(() =>
    this.res.hasValue() ? (this.res.value() ?? null) : null,
  );
  protected readonly item = computed(() => this.detail()?.item ?? null);
  protected readonly loadError = computed(() => {
    const e = this.res.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse &&
      (e.status === 404 || e.status === 400 || e.status === 403)
      ? 'الصنف غير موجود أو خارج صلاحياتك.'
      : 'تعذّر تحميل الصنف.';
  });

  protected readonly canEdit = computed(() => this.permissions.has(this.P.Products.Update));
  protected readonly canBalance = computed(() =>
    this.permissions.hasAny([this.P.Reports.View, this.P.Stock.View]),
  );

  // ─── sections ───
  private static readonly SECTIONS: readonly Section[] = [
    'data',
    'uoms',
    'reorder',
    'links',
    'balance',
    'lending',
  ];
  protected readonly section = signal<Section>(
    ItemPage.readSection(this.route.snapshot.queryParamMap.get('section')),
  );
  private static readSection(v: string | null): Section {
    return ItemPage.SECTIONS.includes(v as Section) ? (v as Section) : 'data';
  }
  protected readonly sections = computed<readonly SegmentOption[]>(() => {
    const it = this.item();
    const out: SegmentOption[] = [{ value: 'data', label: 'البيانات' }];
    out.push({ value: 'uoms', label: 'الوحدات' }, { value: 'reorder', label: 'حد الطلب' });
    if (this.canBalance()) out.push({ value: 'balance', label: 'الرصيد' });
    out.push({ value: 'links', label: 'الارتباطات' });
    if (it?.isLendable && this.permissions.has(this.P.Lending.View))
      out.push({ value: 'lending', label: 'العُهدة' });
    return out;
  });
  protected setSection(v: string): void {
    this.section.set(v as Section);
    void this.router.navigate([], {
      queryParams: { section: v === 'data' ? null : v },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ─── «البيانات» ───
  protected readonly form = signal<DataForm>({
    nameAr: '',
    itemGroupId: '',
    stockUomId: '',
    description: '',
  });
  protected readonly dirty = computed(() => {
    const it = this.item();
    const f = this.form();
    return (
      !!it &&
      (f.nameAr !== it.nameAr ||
        f.itemGroupId !== it.itemGroupId ||
        f.stockUomId !== it.stockUomId ||
        f.description !== (it.description ?? ''))
    );
  });
  protected readonly busy = signal(false);
  protected readonly dataError = signal<string | null>(null);
  protected readonly groupOptions = computed<readonly FieldOption[]>(() =>
    this.reference.categoryOptions(),
  );
  protected readonly unitOptions = computed<readonly FieldOption[]>(() => {
    const it = this.item();
    const opts = [...this.reference.activeUnits().values()].map((u) => ({
      value: u.id,
      label: u.nameAr,
    }));
    if (it && !opts.some((o) => o.value === it.stockUomId))
      opts.unshift({ value: it.stockUomId, label: this.unitName(it.stockUomId) });
    return opts;
  });

  constructor() {
    effect(() => {
      const it = this.item();
      if (!it) return;
      untracked(() => {
        this.form.set({
          nameAr: it.nameAr,
          itemGroupId: it.itemGroupId,
          stockUomId: it.stockUomId,
          description: it.description ?? '',
        });
        if (!this.sections().some((s) => s.value === this.section())) this.setSection('data');
      });
    });
    // R1: the template of a variant resolves to a name.
    effect(() => {
      const t = this.item()?.variantOfId;
      if (t) untracked(() => this.reference.resolveItems([t]));
    });
  }

  protected unitName(id: string | null | undefined): string {
    return id ? (this.reference.units().get(id)?.nameAr ?? '—') : '—';
  }
  protected templateName(id: string): string {
    return this.reference.items().get(id)?.nameAr ?? '—';
  }

  protected patch(p: Partial<DataForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  protected async saveData(): Promise<void> {
    const it = this.item();
    const f = this.form();
    if (!it) return;
    if (!f.nameAr.trim()) return this.dataError.set('الاسم مطلوب.');
    await this.run(this.dataError, async () => {
      await firstValueFrom(
        this.api.update(it.id, {
          nameAr: f.nameAr.trim(),
          itemGroupId: f.itemGroupId,
          stockUomId: f.stockUomId,
          description: f.description.trim() || null,
        }),
      );
      this.toast.show('تم حفظ الصنف.', 'success');
    });
  }

  protected async toggleActive(): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(this.dataError, async () => {
      await firstValueFrom(this.api.setActive(it.id, !it.isActive));
      this.toast.show(it.isActive ? 'أُلغي تفعيل الصنف.' : 'فُعِّل الصنف.', 'success');
    });
  }

  // ─── «السمات» (ITEM-ATTR): added at any time, removed while no variant uses it ───
  private readonly attributesRes = safeRxResource({
    params: () => (this.item() && this.item()!.kind !== 'Variant' && this.canEdit() ? true : null),
    stream: ({ params }) => (params ? this.attributesApi.list() : of([])),
  });
  protected readonly newAttributeId = signal('');
  protected readonly attributeError = signal<string | null>(null);
  protected readonly addableAttributes = computed<readonly FieldOption[]>(() => {
    const taken = new Set((this.detail()?.templateAttributes ?? []).map((a) => a.attributeId));
    return [
      { value: '', label: 'اختر سمة' },
      ...(this.attributesRes.value() ?? [])
        .filter((a) => a.isActive && !taken.has(a.id))
        .map((a) => ({ value: a.id, label: a.isUnit ? `${a.nameAr} (وحدة قياس)` : a.nameAr })),
    ];
  });

  protected async addAttribute(): Promise<void> {
    const it = this.item();
    if (!it || !this.newAttributeId()) return;
    await this.run(this.attributeError, async () => {
      await firstValueFrom(this.api.addAttribute(it.id, this.newAttributeId()));
      this.newAttributeId.set('');
      this.toast.show('أُضيفت السمة للصنف.', 'success');
    });
  }

  protected async removeAttribute(attributeId: string): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(this.attributeError, async () => {
      await firstValueFrom(this.api.removeAttribute(it.id, attributeId));
      this.toast.show('أُزيلت السمة من الصنف.', 'success');
    });
  }

  // ─── «الوحدات» ───
  protected readonly uomsRes = safeRxResource({
    params: () =>
      this.section() === 'uoms' && this.item() ? { id: this.id(), t: this.tick() } : null,
    stream: ({ params }) =>
      params ? this.api.uoms(params.id) : of([] as readonly ResolvableUom[]),
  });
  protected readonly uoms = computed<readonly ResolvableUom[]>(
    () => this.uomsRes.value() ?? this.detail()?.uoms ?? [],
  );
  protected readonly uomError = signal<string | null>(null);
  protected readonly newUomId = signal('');
  protected readonly newFactor = signal<number | null>(null);
  protected readonly addableUnits = computed<readonly FieldOption[]>(() => {
    const taken = new Set(
      this.uoms()
        .filter((u) => u.source === 'Stock' || u.source === 'Item')
        .map((u) => u.uomId),
    );
    return [
      { value: '', label: 'اختر وحدة' },
      ...[...this.reference.activeUnits().values()]
        .filter((u) => !taken.has(u.id))
        .map((u) => ({ value: u.id, label: u.nameAr })),
    ];
  });

  protected async addUom(): Promise<void> {
    const it = this.item();
    if (!it) return;
    if (!this.newUomId() || !this.newFactor() || this.newFactor()! <= 0)
      return this.uomError.set('اختر الوحدة وأدخل معاملًا أكبر من صفر.');
    await this.run(this.uomError, async () => {
      await firstValueFrom(this.api.addUom(it.id, this.newUomId(), this.newFactor()!));
      this.newUomId.set('');
      this.newFactor.set(null);
      this.toast.show('أُضيفت الوحدة للصنف.', 'success');
    });
  }

  protected async removeUom(u: ResolvableUom): Promise<void> {
    const it = this.item();
    if (!it) return;
    await this.run(this.uomError, async () => {
      await firstValueFrom(this.api.removeUom(it.id, u.uomId));
      this.toast.show('أُزيلت الوحدة من الصنف.', 'success');
    });
  }

  protected readonly testUomId = signal('');
  protected readonly testQty = signal<number | null>(1);
  protected readonly testResult = signal<UomConversionTest | null>(null);
  protected readonly testError = signal<string | null>(null);
  protected readonly testUnits = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'اختر وحدة' },
    ...[...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })),
  ]);

  protected async runTest(): Promise<void> {
    const it = this.item();
    if (!it || !this.testUomId()) return;
    this.testError.set(null);
    this.testResult.set(null);
    try {
      this.testResult.set(
        await firstValueFrom(
          this.uomsApi.test(it.id, this.testUomId(), this.testQty() ?? undefined),
        ),
      );
    } catch (e: unknown) {
      this.testError.set(this.text(e));
    }
  }

  protected testSourceText(source: string): string {
    return (UOM_SOURCE_LABELS as Record<string, string>)[source] ?? source;
  }

  // ─── «حد الطلب» ───
  protected readonly levelsRes = safeRxResource({
    params: () =>
      this.section() === 'reorder' && this.item() ? { id: this.id(), t: this.tick() } : null,
    stream: ({ params }) => (params ? this.api.reorderLevels(params.id) : of([])),
  });
  protected readonly levelDraft = signal<ReadonlyMap<string, number | null>>(new Map());
  protected readonly levelRows = computed(() => {
    const saved = new Map((this.levelsRes.value() ?? []).map((l) => [l.warehouseId, l.minQty]));
    const ids = new Set([...this.reference.activeWarehouses().keys(), ...saved.keys()]);
    return [...ids].map((id) => ({
      warehouseId: id,
      name: this.reference.warehouses().get(id)?.nameAr ?? '—',
      saved: saved.get(id) ?? null,
    }));
  });
  protected readonly levelError = signal<string | null>(null);
  protected levelValue(warehouseId: string, saved: number | null): number | null {
    return this.levelDraft().has(warehouseId)
      ? (this.levelDraft().get(warehouseId) ?? null)
      : saved;
  }
  protected setLevel(warehouseId: string, v: number | null): void {
    this.levelDraft.update((m) => new Map(m).set(warehouseId, v));
  }
  protected async saveLevel(warehouseId: string): Promise<void> {
    const it = this.item();
    const v = this.levelDraft().get(warehouseId);
    if (!it || v === undefined) return;
    if (v === null || v < 0) return this.levelError.set('أدخل حدًا أدنى صفرًا أو أكبر.');
    await this.run(this.levelError, async () => {
      await firstValueFrom(this.api.setReorderLevel(it.id, warehouseId, v));
      this.levelDraft.update((m) => {
        const n = new Map(m);
        n.delete(warehouseId);
        return n;
      });
      this.toast.show('حُفظ حد الطلب.', 'success');
    });
  }

  // ─── J (R2): stock levels per warehouse, shown above the balance table ───
  protected readonly stockLevelsRes = safeRxResource({
    params: () => (this.section() === 'balance' && this.item() && this.canBalance() ? { id: this.id(), t: this.tick() } : null),
    stream: ({ params }) => (params ? this.api.stockLevels(params.id) : of(undefined)),
  });

  // ─── J (R4): «الارتباطات» - three columns of counts, each row a link to its list filtered by the item ───
  protected readonly connectionsRes = safeRxResource({
    params: () => (this.section() === 'links' && this.item() ? { id: this.id(), t: this.tick() } : null),
    stream: ({ params }) => (params ? this.api.connections(params.id) : of(undefined)),
  });
  protected readonly connectionColumns = computed<readonly ConnectionColumn[]>(() => {
    const rows = this.connectionsRes.value() ?? [];
    const n = (kind: string) => rows.find((r) => r.kind === kind)?.count ?? 0;
    const docs = (kind: string, tab: string, label: string): ConnectionRow => ({
      label, count: n(kind), path: '/inventory/documents', query: { tab },
    });
    return [
      { heading: 'الحركة', rows: [
        docs('OpeningBalance', 'ob', 'رصيد أول المدة'), docs('PurchaseReceipt', 'pr', 'الاستلام'),
        docs('StockIssue', 'si', 'الصرف'), docs('StockTransfer', 'st', 'التحويل'), docs('StockAdjustment', 'sa', 'التسوية'),
      ] },
      { heading: 'المصادر والشراء', rows: [
        { label: 'أوامر شراء مفتوحة', count: n('PurchaseOrder'), path: '/inventory/purchase-orders' },
        { label: 'حدود الطلب', count: n('ReorderLevel') },
      ] },
      { heading: 'الصنف', rows: [
        { label: 'المتغيرات', count: n('Variant') },
        { label: 'قطع العهدة', count: n('LendableUnit') },
      ] },
    ];
  });

  /** D-9: the lending action exists only for a lending item AND a caller who may lend - otherwise it is not rendered. */
  protected readonly canLend = computed(() => !!this.item()?.isLendable && this.permissions.has(this.P.Lending.Manage));

  // ─── «الرصيد» (AF-10) ───
  protected readonly balanceRes = safeRxResource({
    params: () =>
      this.section() === 'balance' && this.item() && this.canBalance()
        ? { id: this.id(), t: this.tick() }
        : null,
    stream: ({ params }) =>
      params
        ? this.reports.balance({
            itemIds: [params.id],
            groupBy: 'warehouse',
            page: 0,
            pageSize: 200,
          })
        : of(null),
  });

  // ─── variants ───
  protected readonly variantsOpen = signal(false);
  protected readonly canCreateVariants = computed(
    () => this.item()?.kind === 'Template' && this.permissions.has(this.P.Products.Create),
  );

  protected reload(): void {
    this.tick.update((t) => t + 1);
    this.reference.invalidateItems();
  }

  private async run(
    error: WritableSignal<string | null>,
    action: () => Promise<void>,
  ): Promise<void> {
    this.busy.set(true);
    error.set(null);
    try {
      await action();
      this.reload();
    } catch (e: unknown) {
      error.set(this.text(e));
    } finally {
      this.busy.set(false);
    }
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
