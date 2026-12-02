import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { LineNamesStore } from '@data/kitchen/line-names.store';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { PlanSuggestion, ProductionLineCard, ProductionLineDetail, RecipeVersionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { type KpiItem, AmsKpiRow } from '@ui/kpi-row/kpi-row';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { CloseLineDialog } from './close-line-dialog';
import { RequestMaterialsDialog } from './request-materials-dialog';
import { RunConfirmDialog } from './run-confirm-dialog';

interface LineAction {
  readonly id: string;
  readonly label: string;
}

const CLOSED = new Set(['Produced', 'ClosedShort', 'Cancelled']);

/**
 * KW4 (BRD §9.1): the production line card («ملف بند الإنتاج», `/kitchen/lines/:id`). One read of `/card` (materials balance,
 * one serving, cost, supply, runs, batches, timeline - frozen once the line closes) and one of `/production-lines/{id}` (the
 * ingredients' retained / pending, material requests, movements) for the actions. Each button is a permission AND the
 * line's state, as the API handlers decide it: edit (Draft), plan (no run yet), sponsor, request materials / run (approved
 * and open), close-out (ToClose), close short, cancel (open, no run), delete. Money is «—» without `Kitchen.Costing.View`.
 */
const LINE_NOTES: Readonly<Record<string, string>> = {
  approved: 'اعتُمد',
  reopened: 'أُعيد فتحه',
  'dev fixture': 'بيانات تجربة (تطوير)',
};

@Component({
  selector: 'app-kitchen-production-line-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsPrintPage,
    AmsCard,
    AmsDate,
    AmsDialog,
    AmsField,
    AmsKpiRow,
    AmsMenuButton,
    AmsTabs,
    AmsPill,
    AmsReasonDialog,
    AmsSupplierLookupPicker,
    KitchenDeleteDialog,
    CloseLineDialog,
    RequestMaterialsDialog,
    RunConfirmDialog,
  ],
  templateUrl: './production-line-page.html',
  styleUrl: './kitchen-page.scss',
})
export class ProductionLinePage {
  /** KW: line notes the API stored in English before KWZ (`approved`, `reopened`, `dev fixture`) read in Arabic. */
  protected lineNote(note: string | null): string {
    if (!note) return '—';
    return LINE_NOTES[note] ?? note;
  }

  private readonly router = inject(Router);
  private readonly production = inject(KitchenProductionApiService);
  private readonly lineNames = inject(LineNamesStore);
  private readonly runsApi = inject(KitchenRunsApiService);
  private readonly masters = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly gate = inject(KitchenWriteGate);
  protected readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  protected readonly P = KitchenPermissions;
  protected readonly number = number;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;

  /** K-R3: set when the record opens in its list's floating window (`app-kitchen-record-window`); else the route's id. */
  readonly recordId = input<string | null>(null);
  /** K-R3: the record left its window (deleted) - the list closes the window and reloads. */
  readonly left = output<void>();
  /** K-R4 (dashboard B): the board card's main action - opened once, as soon as the line has loaded and allows it. */
  readonly startAction = input<string | null>(null);
  private startedAction = false;
  private readonly routeId = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => p.get('id'))), { initialValue: null });
  protected readonly id = computed(() => this.recordId() ?? this.routeId());
  private readonly tick = signal(0);

  private readonly cardRes = safeRxResource({
    params: () => (this.id() ? { id: this.id()!, t: this.tick() } : undefined),
    stream: ({ params }) => this.runsApi.card(params.id),
  });
  private readonly detailRes = safeRxResource({
    params: () => (this.id() ? { id: this.id()!, t: this.tick() } : undefined),
    stream: ({ params }) => this.production.line(params.id),
  });
  protected readonly card = computed<ProductionLineCard | null>(() => (this.cardRes.hasValue() ? (this.cardRes.value() ?? null) : null));
  protected readonly detail = computed<ProductionLineDetail | null>(() => (this.detailRes.hasValue() ? (this.detailRes.value() ?? null) : null));
  protected readonly loadError = computed(() => {
    const e = this.cardRes.error() ?? this.detailRes.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && e.status === 404 ? 'البند غير موجود أو خارج صلاحياتك.' : 'تعذّر تحميل البند.';
  });


  /** FIX-K2: the browser print of the line card (styles/_print.scss shows only the ams-print-page region). */
  protected print(): void {
    window.print();
  }
  protected readonly line = computed(() => this.detail()?.line ?? this.card()?.line ?? null);
  protected readonly status = computed(() => this.line()?.status ?? '');
  protected readonly isOpen = computed(() => !!this.line() && !CLOSED.has(this.status()));
  protected readonly isDraft = computed(() => this.status() === 'Draft');
  protected readonly isApproved = computed(() => this.isOpen() && !this.isDraft());
  protected readonly writable = computed(() => this.gate.canCreateFor(this.detail()?.kitchenId));
  protected readonly can = computed(() => {
    const l = this.line();
    const w = this.writable();
    const runs = l?.runCount ?? 0;
    return {
      edit: w && this.isDraft() && this.permissions.has(KitchenPermissions.Production.Create),
      plan: w && this.isOpen() && runs === 0 && this.permissions.has(KitchenPermissions.Production.Create),
      sponsor: w && this.isOpen() && this.permissions.has(KitchenPermissions.Production.Create),
      rename: w && this.permissions.has(KitchenPermissions.Production.Create),
      request: w && this.isApproved() && this.permissions.has(KitchenPermissions.MaterialRequests.Submit),
      run: w && this.isApproved() && this.permissions.has(KitchenPermissions.Production.Produce),
      closeOut: w && this.status() === 'ToClose' && this.permissions.has(KitchenPermissions.Production.Produce),
      closeShort: w && this.isApproved() && this.permissions.has(KitchenPermissions.Production.Cancel),
      cancel: w && this.isOpen() && runs === 0 && this.permissions.has(KitchenPermissions.Production.Cancel),
      extra: this.isApproved() && this.permissions.has(KitchenPermissions.Extras.Create),
      delete: KitchenDeleteDialog.allowed(this.permissions, 'line'),
    };
  });

  /** K-R3 (record A): every allowed action in priority order - the first is the status's main one. */
  private readonly actions = computed<readonly LineAction[]>(() => {
    const a = this.can();
    const all: (LineAction & { on: boolean })[] = [
      { id: 'run', label: 'تأكيد تشغيلة', on: a.run },
      { id: 'close-out', label: 'إغلاق البند', on: a.closeOut },
      { id: 'request-materials', label: 'طلب المواد', on: a.request },
      { id: 'edit', label: 'تعديل', on: a.edit },
      { id: 'extra', label: '+ مادة إضافية', on: a.extra },
      { id: 'plan', label: 'تغيير الخطة', on: a.plan },
      { id: 'sponsor', label: 'تغيير الراعي', on: a.sponsor },
      { id: 'rename', label: 'تعديل الاسم', on: a.rename },
      { id: 'close-short', label: 'إغلاق ناقصًا', on: a.closeShort },
      { id: 'cancel', label: 'إلغاء البند', on: a.cancel },
      { id: 'delete', label: 'حذف', on: a.delete },
      { id: 'print', label: 'طباعة البطاقة', on: true },
    ];
    return all.filter((x) => x.on).map(({ id, label }) => ({ id, label }));
  });
  protected readonly headActions = computed(() =>
    this.actions()
      .filter((x) => x.id !== 'cancel' && x.id !== 'delete')
      .slice(0, 3)
      .map((x, i) => ({ ...x, variant: (i === 0 && x.id !== 'print' ? 'primary' : 'secondary') as 'primary' | 'secondary' })),
  );
  protected readonly moreActions = computed<readonly MenuItem[]>(() => {
    const shown = new Set(this.headActions().map((x) => x.id));
    return this.actions()
      .filter((x) => !shown.has(x.id))
      .map((x) => ({ id: x.id, label: x.label, path: null, query: null }));
  });
  private readonly autoStart = effect(() => {
    const want = this.startAction();
    const list = this.actions();
    if (!want || this.startedAction || !this.card() || !this.detail()) return;
    this.startedAction = true;
    if (list.some((x) => x.id === want)) this.doAction(want);
  });
  protected doAction(id: string): void {
    switch (id) {
      case 'run': this.runOpen.set(true); break;
      case 'close-out': this.startClose('out'); break;
      case 'request-materials': this.requestOpen.set(true); break;
      case 'edit': this.startEdit(); break;
      case 'extra': this.addExtra(); break;
      case 'plan': this.startPlan(); break;
      case 'sponsor': this.startSponsor(); break;
      case 'rename': this.startRename(); break;
      case 'close-short': this.startClose('short'); break;
      case 'cancel': this.cancelOpen.set(true); break;
      case 'delete': this.del()?.start(); break;
      case 'print': this.print(); break;
    }
  }

  /** K-R3: the five tabs of the line record (print shows every one). */
  protected readonly tab = signal('summary');
  private readonly del = viewChild<KitchenDeleteDialog>('del');
  protected readonly extraMaterials = computed(() => (this.card()?.materials ?? []).filter((m) => m.isExtra));
  protected readonly tabs = computed<readonly TabItem[]>(() => {
    const c = this.card();
    return [
      { id: 'summary', label: 'ملخص' },
      { id: 'materials', label: 'المواد', count: c ? c.materials.filter((m) => !m.isExtra).length : null },
      { id: 'runs', label: 'التشغيلات', count: c ? c.runs.length : null },
      { id: 'extras', label: 'المواد الإضافية', count: c ? this.extraMaterials().length : null },
      { id: 'history', label: 'السجل' },
    ];
  });

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const c = this.card();
    if (!c) return [];
    return [
      { key: 'planned', label: 'مخطط', value: number(c.plannedServings) },
      { key: 'produced', label: 'منتج', value: number(c.producedServings) },
      { key: 'open', label: 'مفتوح', value: number(c.openServings) },
      { key: 'over', label: 'فوق الخطة', value: number(c.overPlan) },
      { key: 'runs', label: 'التشغيلات', value: number(c.runCount) },
      { key: 'hours', label: 'ساعات الإنتاج', value: number(c.productionHours) },
    ];
  });

  /** Item names for the movements (the ingredients carry them). */
  private readonly itemNames = computed(() => new Map((this.detail()?.ingredients ?? []).map((i) => [i.itemId, i.itemNameAr])));

  constructor() {
    effect(() => {
      const d = this.detail();
      const c = this.card();
      if (d?.line.sponsorSupplierId) this.reference.resolveSuppliers([d.line.sponsorSupplierId]);
      const people = [...(c?.timeline ?? []), ...(d?.history ?? [])].map((h) => h.employeeId).concat((c?.runs ?? []).map((r) => r.employeeId));
      const ids = people.filter((x): x is string => !!x);
      if (ids.length) this.reference.resolveEmployeeNames(ids);
      const missing = (d?.movements ?? []).map((m) => m.itemId).filter((x) => !this.itemNames().get(x));
      if (missing.length) this.reference.resolveItems(missing);
    });
  }

  protected pill(status: string) {
    return kitchenPill('kitchenLineStatus', status);
  }
  protected sponsorName(id: string | null): string {
    if (!id) return 'بلا راعٍ';
    return this.reference.suppliers().get(id)?.nameAr ?? '—';
  }
  protected employeeName(id: string | null): string {
    if (!id) return 'النظام';
    return this.reference.employeeNames().get(id)?.fullNameAr ?? '—';
  }
  protected itemName(id: string): string {
    return this.itemNames().get(id) ?? this.reference.items().get(id)?.nameAr ?? '—';
  }
  protected supplyKind(kind: string): string {
    return ({ Transfer: 'تحويل', Purchase: 'أمر شراء', Return: 'مرتجع' } as Record<string, string>)[kind] ?? 'توريد';
  }
  /** A transfer into the kitchen store is «مُستلم» once Submitted (not the inventory list's «مُرسل للمخزن»); a return is a
   * kitchen document; a purchase order keeps the shared PO words. */
  protected supplyStatus(kind: string, status: string | null): string {
    if (!status) return '—';
    if (kind === 'Transfer') return enumLabel('kitchenTransferStatus', status);
    if (kind === 'Return') return enumLabel('kitchenDocumentStatus', status);
    return docStatusPill(status).label;
  }
  protected requestStatus(status: string) {
    return kitchenPill('kitchenMaterialRequestStatus', status);
  }

  protected reload(): void {
    this.tick.update((t) => t + 1);
  }

  // ─── edit (Draft) ───────────────────────────────────────────────────────────────────────────
  protected readonly editOpen = signal(false);
  protected readonly editServings = signal<number | null>(null);
  protected readonly editDate = signal<string | null>(null);
  protected readonly editVersion = signal<string | null>(null);
  protected readonly versions = signal<readonly RecipeVersionSummary[]>([]);
  protected readonly versionOptions = computed<readonly FieldOption[]>(() =>
    this.versions().map((v) => ({ value: v.id, label: `${v.code} — ${enumLabel('recipeMode', v.mode)}${v.isCurrent ? ' (الحالية)' : ''}` })),
  );
  protected readonly busy = signal(false);
  protected readonly dialogError = signal<string | null>(null);

  protected async startEdit(): Promise<void> {
    const l = this.line();
    if (!l) return;
    this.editServings.set(l.plannedServings);
    this.editDate.set(l.plannedDate);
    this.editVersion.set(l.recipeVersionId);
    this.dialogError.set(null);
    this.editOpen.set(true);
    try {
      this.versions.set((await firstValueFrom(this.masters.meal(l.mealId))).versions);
    } catch {
      this.versions.set([]);
    }
  }

  protected async saveEdit(): Promise<void> {
    const l = this.line();
    const servings = this.editServings();
    const date = this.editDate();
    if (!l || !servings || servings < 1 || !Number.isInteger(servings) || !date) {
      this.dialogError.set('أدخل عدد حصص صحيحًا وتاريخًا.');
      return;
    }
    await this.act(() => this.production.updateLine(l.id, { servings, plannedDate: date, recipeVersionId: this.editVersion() }), 'حُفظ البند.', () =>
      this.editOpen.set(false),
    );
  }

  // ─── plan ───────────────────────────────────────────────────────────────────────────────────
  protected readonly planOpen = signal(false);
  protected readonly planId = signal<string | null>(null);
  protected readonly suggestions = signal<readonly PlanSuggestion[]>([]);
  protected readonly planOptions = computed<readonly FieldOption[]>(() =>
    this.suggestions().map((s) => ({
      value: s.id,
      label: `${s.number} — ${s.nameAr} (${formatDateOnly(s.fromDate)} – ${formatDateOnly(s.toDate)})${s.coversDate ? ' · تغطي التاريخ' : ''}`,
    })),
  );

  protected async startPlan(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.planId.set(d.line.operationalPlanId);
    this.dialogError.set(null);
    this.planOpen.set(true);
    try {
      this.suggestions.set(await firstValueFrom(this.production.planSuggestions(d.seasonId, d.line.mealId, d.line.plannedDate)));
    } catch {
      this.suggestions.set([]);
    }
  }

  protected async savePlan(): Promise<void> {
    const l = this.line();
    if (!l) return;
    await this.act(() => this.production.setLinePlan(l.id, { operationalPlanId: this.planId() }), 'تغيّرت خطة البند.', () => this.planOpen.set(false));
  }

  // ─── sponsor ────────────────────────────────────────────────────────────────────────────────
  protected readonly sponsorOpen = signal(false);
  protected readonly sponsorId = signal<string | null>(null);
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected startSponsor(): void {
    this.sponsorId.set(this.line()?.sponsorSupplierId ?? null);
    this.dialogError.set(null);
    this.sponsorOpen.set(true);
  }

  protected async saveSponsor(): Promise<void> {
    const l = this.line();
    if (!l) return;
    await this.act(() => this.production.setLineSponsor(l.id, { sponsorSupplierId: this.sponsorId() }), 'تغيّر راعي البند.', () =>
      this.sponsorOpen.set(false),
    );
  }

  // ─── name (KD-N) ────────────────────────────────────────────────────────────────────────────
  protected readonly renameOpen = signal(false);
  protected readonly renameValue = signal('');

  protected startRename(): void {
    this.renameValue.set(this.line()?.nameAr ?? '');
    this.dialogError.set(null);
    this.renameOpen.set(true);
  }

  protected async saveRename(): Promise<void> {
    const l = this.line();
    if (!l) return;
    const nameAr = this.renameValue().trim();
    if (nameAr.length > 120) {
      this.dialogError.set('اسم البند أطول من 120 حرفًا.');
      return;
    }
    await this.act(() => this.production.renameLine(l.id, { nameAr: nameAr || null }), 'حُفظ اسم البند.', () => {
      this.lineNames.forget(l.id);
      this.renameOpen.set(false);
    });
  }

  // ─── the other dialogs ──────────────────────────────────────────────────────────────────────
  protected readonly requestOpen = signal(false);
  protected readonly runOpen = signal(false);
  protected readonly closeOpen = signal(false);
  protected readonly closeMode = signal<'out' | 'short'>('out');
  protected readonly cancelOpen = signal(false);

  protected startClose(mode: 'out' | 'short'): void {
    this.closeMode.set(mode);
    this.closeOpen.set(true);
  }

  protected async cancelLine(reason: string): Promise<void> {
    const l = this.line();
    if (!l) return;
    await this.act(() => this.production.cancelLine(l.id, { reason }), 'أُلغي البند.');
  }

  protected addExtra(): void {
    const l = this.line();
    if (l) void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'extras', new: 1, line: l.id } });
  }

  protected afterDelete(): void {
    if (this.recordId()) {
      this.left.emit();
      return;
    }
    void this.router.navigate(['/kitchen/production'], { queryParams: { tab: 'lines' } });
  }

  private async act(call: () => Observable<unknown>, success: string, after?: () => void): Promise<void> {
    this.busy.set(true);
    this.dialogError.set(null);
    try {
      await firstValueFrom(call());
      this.toast.show(success, 'success');
      after?.();
      this.reload();
    } catch (e) {
      const message = e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.';
      if (this.editOpen() || this.planOpen() || this.sponsorOpen() || this.renameOpen()) this.dialogError.set(message);
      else this.toast.show(message, 'danger');
    } finally {
      this.busy.set(false);
    }
  }
}
