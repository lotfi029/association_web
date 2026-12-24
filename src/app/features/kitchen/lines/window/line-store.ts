import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, InjectionToken, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom, forkJoin, of, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions, type Permission } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { LineCardBatch } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import type { TabItem } from '@ui/tabs/tabs';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../../shared/kitchen-delete-dialog';
import { kitchenPill } from '../../shared/kitchen-pill';
import { heldNow, lineNow, lineOrders, lineStatus } from '../line-now';

export type LineTabId = 'now' | 'materials' | 'cost' | 'log';

/** The current step of «الآن»: what the one main button does. */
export interface LineStep {
  run(): void | Promise<void>;
  /** The step is a form to look over first: a card's button opens the line on it and does not press it. */
  readonly filled?: boolean;
}
/** Each step component provides itself under this token; «الآن» finds it there. */
export const LINE_STEP = new InjectionToken<LineStep>('LINE_STEP');

export type LineMenuId = 'purchase' | 'edit' | 'extra' | 'other-cost' | 'meals-out' | 'meals-back' | 'print' | 'cancel' | 'delete';

const P = KitchenPermissions;
/** KPW-5: a line may be bought for while it waits for materials or is ready. */
const BUYABLE = ['AwaitingMaterials', 'Ready'];

/**
 * One production line open in its window or on its page: what was read, what it waits for, what the caller may do and what
 * is open inside. Both shells provide it (`line-window.ts`, `production-line-page.ts`), and every part of the line reads it.
 */
@Injectable()
export class LineStore {
  private readonly production = inject(KitchenProductionApiService);
  private readonly runs = inject(KitchenRunsApiService);
  private readonly mealsOut = inject(KitchenMealsOutApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  private readonly shown = signal<string | null>(null);
  readonly id = this.shown.asReadonly();
  /** Opens a line, with nothing of the last one left open. `startWith` is a card's button: the step it names is run once,
   * when the line has loaded and still waits for it. */
  show(id: string | null, run: string | null, startWith: string | null): void {
    this.shown.set(id);
    this.run.set(run);
    this.startWith = startWith;
    this.editing.set(false);
    this.buying.set(false);
    this.moving.set(null);
    this.failure.set(null);
    this.asking.set(null);
  }

  // One read, so a step is never worked out from the new status and the old materials or meals.
  private readonly read = safeRxResource({
    params: () => this.id() ?? undefined,
    stream: ({ params: id }) =>
      forkJoin({
        card: this.runs.card(id),
        detail: this.production.line(id),
        batches: this.has(P.Stock.View) ? this.mealsOut.batches({ lineId: id }) : of(null),
      }),
  });
  readonly card = computed(() => this.read.value()?.card ?? null);
  readonly detail = computed(() => this.read.value()?.detail ?? null);
  readonly line = computed(() => this.detail()?.line ?? null);
  readonly loadError = computed(() => {
    const e = this.read.error();
    if (!e) return null;
    return e instanceof HttpErrorResponse && e.status === 404 ? 'البند غير موجود أو خارج صلاحياتك.' : 'تعذّر تحميل البند.';
  });

  readonly name = computed(() => this.line()?.displayNameAr ?? this.line()?.mealNameAr ?? '—');
  readonly status = computed(() => lineStatus(this.line()?.status ?? ''));
  readonly pill = computed(() => kitchenPill('kitchenLineStatus', this.status()));
  readonly isDraft = computed(() => this.status() === 'Draft');
  readonly isOpen = computed(() => !!this.line() && !['Produced', 'Cancelled'].includes(this.status()));

  // ─── what it waits for ──────────────────────────────────────────────────────────────────────
  // The card of a produced line is frozen as it finished: what is left of its materials and meals is read beside it.
  readonly leftovers = computed(() => {
    const held = heldNow(this.detail()?.movements ?? []);
    return (this.card()?.materials ?? []).map((m) => ({ ...m, retained: held.get(m.itemId) ?? 0 })).filter((m) => m.retained > 0);
  });
  readonly batches = computed<readonly LineCardBatch[]>(() => this.read.value()?.batches ?? this.card()?.batches ?? []);
  readonly readyInKitchen = computed(() => this.batches().reduce((t, b) => t + b.remaining, 0));
  readonly inWarehouse = computed(() => this.batches().reduce((t, b) => t + (b.inWarehouse ?? 0), 0));
  readonly orders = computed(() => lineOrders(this.detail()?.materialRequests ?? []));
  readonly now = computed(() =>
    lineNow({ status: this.status(), orders: this.orders(), leftovers: this.leftovers().length > 0, mealsLeft: this.readyInKitchen() }),
  );

  /** What it needs, has coming and still lacks; read only while it waits for materials. */
  private readonly needs = safeRxResource({
    params: () => (this.status() === 'AwaitingMaterials' ? (this.id() ?? undefined) : undefined),
    stream: ({ params: id }) => this.production.lineMaterials(id),
  });
  readonly toBuy = computed(() => (this.needs.value()?.items ?? []).filter((i) => i.toBuy > 0));
  readonly onOrder = computed(() => (this.needs.value()?.items ?? []).filter((i) => i.onOrder > 0));

  // ─── what the caller may do ─────────────────────────────────────────────────────────────────
  has(permission: Permission): boolean {
    return this.permissions.has(permission);
  }
  readonly seesCost = computed(() => this.has(P.Costing.View));
  readonly canEdit = computed(() => this.has(P.Production.Create));
  readonly canBuy = computed(() => BUYABLE.includes(this.status()) && this.has(P.MaterialRequests.Submit));
  /** The step's button, for a caller who may make its call. */
  readonly action = computed(() => {
    const { action } = this.now();
    return action && this.permissions.hasAny(action.anyOf) ? action : null;
  });
  /** The one main button: it belongs to «الآن». */
  readonly main = computed(() => (this.tab() === 'now' ? this.action() : null));

  readonly menu = computed<readonly { readonly id: LineMenuId; readonly label: string }[]>(() => {
    if (!this.line()) return [];
    const movesMeals = this.has(P.MealDistributions.Confirm);
    const items: readonly { id: LineMenuId; label: string; on: boolean }[] = [
      { id: 'purchase', label: 'شراء المواد', on: this.canBuy() && this.main()?.id !== 'purchase' },
      { id: 'edit', label: 'تعديل البيانات', on: this.canEdit() },
      { id: 'extra', label: 'مادة إضافية', on: this.isOpen() && !this.isDraft() && this.has(P.Extras.View) && this.has(P.Extras.Create) },
      { id: 'other-cost', label: 'تكلفة أخرى', on: this.status() !== 'Cancelled' && this.seesCost() && this.has(P.Costing.Manage) },
      { id: 'meals-out', label: 'نقل وجبات إلى مخزن', on: movesMeals && this.readyInKitchen() > 0 },
      { id: 'meals-back', label: 'إرجاع وجبات للمطبخ', on: movesMeals && this.inWarehouse() > 0 },
      { id: 'print', label: 'طباعة البطاقة', on: true },
      { id: 'cancel', label: 'إلغاء البند', on: this.isOpen() && this.line()!.runCount === 0 && this.has(P.Production.Cancel) },
      { id: 'delete', label: 'حذف البند', on: KitchenDeleteDialog.allowed(this.permissions, 'line') },
    ];
    return items.filter((x) => x.on);
  });

  // ─── what is open inside ────────────────────────────────────────────────────────────────────
  /** The tab asked for; one the caller may not open falls back to «الآن». */
  readonly asked = signal<string | null>(null);
  readonly tabs = computed<readonly TabItem[]>(() => [
    { id: 'now', label: 'الآن' },
    { id: 'materials', label: 'المواد' },
    ...(this.seesCost() ? [{ id: 'cost', label: 'التكلفة' }] : []),
    { id: 'log', label: 'الإنتاج والسجل' },
  ]);
  readonly tab = computed<LineTabId>(() => (this.tabs().find((t) => t.id === this.asked())?.id ?? 'now') as LineTabId);
  /** The run shown under «الإنتاج والسجل». */
  readonly run = signal<string | null>(null);
  readonly editing = signal(false);
  readonly buying = signal(false);
  readonly moving = signal<'out' | 'back' | null>(null);

  /** The shell's part of moving to a tab: the address. */
  tabMoved: (tab: string) => void = () => undefined;
  goTo(tab: string): void {
    this.failure.set(null);
    this.asking.set(null);
    this.asked.set(tab);
    this.tabMoved(tab);
  }

  // ─── acting ─────────────────────────────────────────────────────────────────────────────────
  /** Set by «الآن» while a step is on screen. */
  step: LineStep | null = null;
  readonly busy = signal(false);
  /** A call is on its way, or the line is being read again after one: the step on screen may be over already. */
  readonly waiting = computed(() => this.busy() || this.read.isLoading());
  /** The step wants one confirmation, in place: until it is given or taken back, the main button says this. */
  readonly asking = linkedSignal<string, string | null>({ source: () => this.now().step, computation: () => null });
  /** The server's sentence for the last refused action. */
  readonly failure = signal<string | null>(null);

  private startWith: string | null = null;
  stepReady(step: LineStep): void {
    this.step = step;
    const wanted = this.startWith;
    this.startWith = null;
    if (wanted && this.main()?.id === wanted && !step.filled) this.runStep();
  }
  runStep(): void {
    if (!this.waiting()) void this.step?.run();
  }

  /** Makes the call; true when it went through (the line is then read again). A refusal shows where `failure` is shown. */
  async act(call: () => Observable<unknown>, success: string): Promise<boolean> {
    this.busy.set(true);
    this.failure.set(null);
    try {
      await firstValueFrom(call(), { defaultValue: null });
      this.toast.show(success, 'success');
      this.reload();
      return true;
    } catch (e) {
      this.failure.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** Grows with every reload, for the parts that read for themselves. */
  readonly version = signal(0);
  /** Reads the line again and keeps it on screen meanwhile. */
  reload(): void {
    this.read.reload();
    this.needs.reload();
    this.version.update((v) => v + 1);
  }

  constructor() {
    effect(() => {
      const [detail, card] = [this.detail(), this.card()];
      if (!detail || !card) return;
      if (detail.line.sponsorSupplierId) this.reference.resolveSuppliers([detail.line.sponsorSupplierId]);
      const people = [...card.timeline, ...card.runs].map((x) => x.employeeId).filter((x) => x !== null);
      if (people.length) this.reference.resolveEmployeeNames(people);
    });
  }

  sponsorName(id: string | null | undefined): string {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : 'بلا راعٍ';
  }
  employeeName(id: string | null): string {
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : 'النظام';
  }
}
