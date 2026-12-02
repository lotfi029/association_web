import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenLookupsApiService, type ProductLookupItem } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { ProductionExtraPreview, ProductionExtraSummary, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import { kitchenPill } from '../shared/kitchen-pill';
import { LineNamesStore } from '@data/kitchen/line-names.store';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'line', label: 'البند' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'item', label: 'المادة' },
  { key: 'quantity', label: 'الكمية', numeric: true },
  { key: 'reason', label: 'السبب' },
  { key: 'value', label: 'القيمة التقديرية', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/** The lines an extra may name (API `CreateProductionExtraHandler`: approved and open). */
const EXTRA_LINE = new Set(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose']);

const options = (labels: Readonly<Record<string, string>>): readonly FieldOption[] => Object.entries(labels).map(([value, label]) => ({ value, label }));

/**
 * KW3 (BRD §10.4 EX-1..EX-6): «المواد الإضافية» - scope null (an org-wide approver sees every kitchen). Filters (status,
 * kitchen), a row opens the drawer (`?open=`): approve / reject (`Extras.Approve` AND `canApprove`; the requester reads
 * «طلبتها أنت — يعتمدها شخص آخر»), cancel (`Extras.Cancel`, pending or approved), delete. «جديد» (`Extras.Create`, `?new=1`,
 * `&line=` presets the line) names an approved open line, the item, quantity, kind, reason and charge, and shows the
 * `/extras/preview` (value, per-serving effect, whether approval is needed) before saving. Money «—» when the API sends null.
 */
@Component({
  selector: 'app-kitchen-extras-list',
  imports: [
    KitchenListShell,
    RouterLink,
    AmsButton,
    AmsDate,
    AmsDialog,
    AmsEmpty,
    AmsEntityPicker,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsReasonDialog,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  templateUrl: './extras-list.html',
  styleUrl: '../lines/kitchen-page.scss',
})
export class ExtrasList {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly scope = inject(ScopeStore);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly P = KitchenPermissions;
  protected readonly enumLabel = enumLabel;
  protected readonly number = number;
  protected readonly money = money;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly kitchenId = signal<string | null>(null);
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scope.kitchenScope().kitchens.map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly kindOptions = options(ENUM_LABELS.extraKind);
  protected readonly reasonOptions = options(ENUM_LABELS.extraReason);
  protected readonly chargeOptions = options(ENUM_LABELS.extraCharge);

  protected readonly extras = safeHttpResource<readonly ProductionExtraSummary[]>(() => {
    const params: Record<string, string> = {};
    if (this.kitchenId()) params['kitchenId'] = this.kitchenId()!;
    return { url: '/api/kitchen/extras', params };
  });
  protected readonly lineNames = inject(LineNamesStore);
  protected readonly rows = computed(() => this.extras.value() ?? []);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.rows().map((r) => r.lineId)));
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.lineNumber, this.lineNames.label(r.lineId, r.lineNumber), r.itemNameAr, r.mealNameAr)),
  );
  protected readonly chips = computed(() =>
    statusChips(Object.keys(ENUM_LABELS.extraStatus), ENUM_LABELS.extraStatus, this.extras.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly paging = new PagingQuery(() => [this.chip(), this.search(), this.kitchenId()], { total: () => this.filtered().length });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (r: ProductionExtraSummary) => r.id;
  protected readonly cellText = (r: ProductionExtraSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'line':
        return this.lineNames.label(r.lineId, r.lineNumber);
      case 'meal':
        return r.mealNameAr ?? '—';
      case 'item':
        return r.itemNameAr ?? '—';
      case 'quantity':
        return number(r.quantity);
      case 'reason':
        return enumLabel('extraReason', r.reasonCategory);
      case 'value':
        return money(r.estimatedValue);
      case 'status':
        return kitchenPill('extraStatus', r.status).label;
      default:
        return '';
    }
  };
  protected pill(status: string) {
    return kitchenPill('extraStatus', status);
  }

  // ─── drawer ─────────────────────────────────────────────────────────────────────────────────
  private readonly tick = signal(0);
  protected readonly detailRes = safeHttpResource<ProductionExtraSummary>(() => {
    this.tick();
    const id = this.drawer.id();
    return id ? `/api/kitchen/extras/${id}` : undefined;
  });
  protected readonly extra = computed(() => (this.detailRes.hasValue() ? (this.detailRes.value() ?? null) : null));
  protected readonly actions = computed(() => {
    const x = this.extra();
    if (!x) return null;
    const pending = x.status === 'PendingApproval';
    const decider = this.permissions.has(KitchenPermissions.Extras.Approve) && pending;
    return {
      approve: decider && x.canApprove,
      ownRequest: decider && !x.canApprove,
      cancel: this.permissions.has(KitchenPermissions.Extras.Cancel) && x.cancellable, // the API's own rule (no run on the line yet)
      delete: KitchenDeleteDialog.allowed(this.permissions, 'extra'),
    };
  });
  protected employeeName(id: string | null): string {
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : '—';
  }

  protected readonly decisionOpen = signal(false);
  protected readonly decision = signal<'approve' | 'reject'>('approve');
  protected readonly decisionNote = signal('');
  protected readonly cancelOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);

  protected startDecision(kind: 'approve' | 'reject'): void {
    this.decision.set(kind);
    this.decisionNote.set('');
    this.actionError.set(null);
    this.decisionOpen.set(true);
  }

  protected async decide(): Promise<void> {
    const x = this.extra();
    if (!x) return;
    const note = this.decisionNote().trim() || null;
    if (this.decision() === 'reject' && !note) {
      this.actionError.set('اكتب سبب الرفض.');
      return;
    }
    await this.act(
      () => (this.decision() === 'approve' ? this.api.approveExtra(x.id, note) : this.api.rejectExtra(x.id, note)),
      this.decision() === 'approve' ? 'اعتُمدت المادة الإضافية.' : 'رُفضت المادة الإضافية.',
      () => this.decisionOpen.set(false),
    );
  }

  protected async cancelExtra(reason: string): Promise<void> {
    const x = this.extra();
    if (x) await this.act(() => this.api.cancelExtra(x.id, reason), 'أُلغيت المادة الإضافية.');
  }

  protected afterDelete(): void {
    this.drawer.close();
    this.extras.reload();
  }

  private async act(call: () => Observable<unknown>, success: string, after?: () => void): Promise<void> {
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(call());
      this.toast.show(success, 'success');
      after?.();
      this.tick.update((t) => t + 1);
      this.extras.reload();
    } catch (e) {
      const message = e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تنفيذ الإجراء.';
      if (this.decisionOpen()) this.actionError.set(message);
      else this.toast.show(message, 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  // ─── create ─────────────────────────────────────────────────────────────────────────────────
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.Extras.Create));
  protected readonly createOpen = signal(false);
  protected readonly lineId = signal<string | null>(null);
  protected readonly itemId = signal<string | null>(null);
  protected readonly itemLabel = signal<string | null>(null);
  protected readonly quantity = signal<number | null>(null);
  protected readonly kind = signal<string | null>('OutsideRecipe');
  protected readonly reasonCategory = signal<string | null>(null);
  protected readonly reasonText = signal('');
  protected readonly charge = signal<string | null>('Production');
  protected readonly createError = signal<string | null>(null);
  protected readonly preview = signal<ProductionExtraPreview | null>(null);
  protected readonly previewing = signal(false);

  private readonly openLines = safeHttpResource<readonly ProductionLineSummary[]>(() =>
    this.createOpen() ? '/api/kitchen/production-lines' : undefined,
  );
  protected readonly lineOptions = computed<readonly FieldOption[]>(() =>
    (this.openLines.value() ?? [])
      .filter((l) => EXTRA_LINE.has(l.status) || l.id === this.lineId())
      .map((l) => ({ value: l.id, label: `${l.displayNameAr ?? l.mealNameAr ?? '—'} (${l.number})` })),
  );
  private readonly products = signal<readonly ProductLookupItem[]>([]);
  protected readonly productOptions = computed<readonly EntityPickerOption[]>(() =>
    this.products().map((p) => ({ id: p.id, label: `${p.nameAr} (${p.unitNameAr})` })),
  );
  private searchNo = 0;

  constructor() {
    openOnNewParam(() => this.canCreate(), () => true, () => this.startCreate(this.route.snapshot.queryParamMap.get('line')), ['line']);
    effect(() => {
      const ids = this.extra() ? [this.extra()!.requestedByEmployeeId, this.extra()!.decidedByEmployeeId].filter((x): x is string => !!x) : [];
      if (ids.length) this.reference.resolveEmployeeNames(ids);
    });
  }

  protected startCreate(lineId: string | null = null): void {
    this.lineId.set(lineId);
    this.itemId.set(null);
    this.itemLabel.set(null);
    this.quantity.set(null);
    this.kind.set('OutsideRecipe');
    this.reasonCategory.set(null);
    this.reasonText.set('');
    this.charge.set('Production');
    this.preview.set(null);
    this.createError.set(null);
    this.createOpen.set(true);
  }

  protected async searchProducts(text: string): Promise<void> {
    const mine = ++this.searchNo;
    try {
      const rows = await firstValueFrom(this.lookups.searchProducts(text.trim()));
      if (mine === this.searchNo) this.products.set(rows.filter((r) => r.isActive));
    } catch {
      if (mine === this.searchNo) this.products.set([]);
    }
  }

  protected pickItem(id: string | null): void {
    this.itemId.set(id);
    const p = this.products().find((x) => x.id === id);
    this.itemLabel.set(p ? p.nameAr : null);
    this.preview.set(null);
  }

  protected async loadPreview(): Promise<void> {
    const lineId = this.lineId();
    const itemId = this.itemId();
    const qty = this.quantity();
    if (!lineId || !itemId || !qty || qty <= 0) return this.createError.set('اختر البند والمادة والكمية أولًا.');
    this.previewing.set(true);
    this.createError.set(null);
    try {
      this.preview.set(await firstValueFrom(this.api.previewExtra(lineId, itemId, qty)));
    } catch (e) {
      this.preview.set(null);
      this.createError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب المعاينة.');
    } finally {
      this.previewing.set(false);
    }
  }

  protected async submitCreate(): Promise<void> {
    const lineId = this.lineId();
    const itemId = this.itemId();
    const qty = this.quantity();
    if (!lineId) return this.createError.set('اختر البند.');
    if (!itemId) return this.createError.set('اختر الصنف.');
    if (!qty || qty <= 0) return this.createError.set('الكمية يجب أن تكون أكبر من صفر.');
    if (!this.reasonCategory()) return this.createError.set('اختر سبب الإضافة.');
    if (!this.reasonText().trim()) return this.createError.set('اكتب سبب الإضافة.');
    const p = this.preview();
    if (!p || p.lineId !== lineId || p.itemId !== itemId || p.quantity !== qty) {
      await this.loadPreview();
      if (this.preview()) this.createError.set('راجع المعاينة ثم احفظ.');
      return;
    }
    this.busy.set(true);
    this.createError.set(null);
    try {
      const created = await firstValueFrom(
        this.api.createExtra({
          lineId,
          itemId,
          quantity: qty,
          kind: this.kind() ?? 'OutsideRecipe',
          reasonCategory: this.reasonCategory()!,
          reasonText: this.reasonText().trim(),
          charge: this.charge() ?? 'Production',
        }),
      );
      this.toast.show(`أُنشئت ${created.number} — ${enumLabel('extraStatus', created.status)}.`, 'success');
      this.createOpen.set(false);
      this.extras.reload();
      this.drawer.open(created.id);
    } catch (e) {
      this.createError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
