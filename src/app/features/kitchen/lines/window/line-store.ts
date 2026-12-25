import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { firstValueFrom, forkJoin, interval, of, take, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions, type Permission } from '@core/permissions/permissions';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { LineCardBatch } from '@data/kitchen/models/kv2.model';
import { injectMayStartOrder } from '@data/kitchen/purchase-order-start';
import { ReferenceStore } from '@data/reference/reference-store';
import type { TabItem } from '@ui/tabs/tabs';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../../shared/kitchen-delete-dialog';
import { kitchenPill } from '../../shared/kitchen-pill';
import { type MealMoveWay, servingsToMove } from '../../shared/meal-move';
import { mayHandOut, mayOpenBatches, mayOpenMaterialRequests } from '../../shared/kitchen-doors';
import { BUY_ACTION, heldNow, lineNow, lineOrders, lineStatus, mayTake } from '../line-now';

export type LineTabId = 'now' | 'materials' | 'cost' | 'log';

/** The current step of «الآن»: what the one main button does. */
export interface LineStep {
  run(): void | Promise<void>;
  /** The button's words, when the click now does something else than the step's own action. */
  label?(): string | null;
  /** The step is a form to look over first: a card's button opens the line on it and does not press it. */
  readonly filled?: boolean;
}
/** Each step component provides itself under this token; «الآن» finds it there. */
export const LINE_STEP = new InjectionToken<LineStep>('LINE_STEP');

/** What a step does on screen once its call is over. It runs only while the line it was made for is still there. */
export interface AfterAct<T> {
  readonly done?: (answer: T) => void;
  /** The call was refused, or its answer was lost. */
  readonly refused?: () => void;
  /** Its answer was lost, and the line has been read again since: if the line shows that it was made, what was sent must not stay ready to send. */
  readonly reread?: () => void;
}

/** What the window that made the line has to say as it opens on it. */
export interface LineArrival {
  /** What is still missing, in words: a step after the line was refused. */
  readonly missing: string | null;
  /** The draft order its items were sent to join. */
  readonly joining: { readonly orderId: string; readonly total: number } | null;
}

export type LineMenuId = 'purchase' | 'edit' | 'extra' | 'other-cost' | 'meals-out' | 'meals-back' | 'print' | 'cancel' | 'delete';

const P = KitchenPermissions;
/** KPW-5: a line may be bought for while it waits for materials or is ready. */
const BUYABLE = ['AwaitingMaterials', 'Ready'];
/** How often, and how many times, the line is read again while the API finishes something. */
const LOOK_EVERY_MS = 2000;
const LOOKS = 10;

/**
 * One production line open in its window or on its page: what was read, what it waits for, what the caller may do and what
 * is open inside. Both shells provide it (`line-window.ts`, `production-line-page.ts`), and every part of the line reads it.
 */
@Injectable()
export class LineStore {
  private readonly production = inject(KitchenProductionApiService);
  private readonly runs = inject(KitchenRunsApiService);
  private readonly purchaseOrders = inject(PurchaseOrdersApiService);
  private readonly mealsOut = inject(KitchenMealsOutApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly destroyed = inject(DestroyRef);

  private readonly shown = signal<string | null>(null);
  readonly id = this.shown.asReadonly();
  /** Opens a line, with nothing of the last one left open. `startWith` is a card's button: the step it names is run once,
   * when the line has loaded and still waits for it. `arrival` is said once, where a refused step says why. */
  show(id: string | null, run: string | null, startWith: string | null, arrival: LineArrival | null = null): void {
    this.shown.set(id);
    this.run.set(run);
    this.startWith.set(startWith);
    this.joining.set(arrival?.joining ?? null);
    this.editing.set(false);
    this.buying.set(false);
    this.moving.set(null);
    this.failure.set(arrival?.missing ?? null);
    this.afterReread.set(null);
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
  /** The cost of one meal: until something is produced, the estimate that counts the extras too. */
  readonly mealCost = computed(() => {
    const cost = this.card()?.cost;
    return cost?.perServingEstimated ? cost.estTotalPerServing : cost?.totalPerServing;
  });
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

  /** What it needs, has coming and still lacks; read only while it waits for materials or is being bought for. */
  private readonly needs = safeRxResource({
    params: () => (this.status() === 'AwaitingMaterials' || this.buyingMore() ? (this.id() ?? undefined) : undefined),
    stream: ({ params: id }) => this.production.lineMaterials(id),
  });
  readonly needsLoading = computed(() => this.needs.isLoading() && !this.needs.hasValue());
  readonly needsFailed = computed(() => !!this.needs.error());
  readonly toBuy = computed(() => (this.needs.value()?.items ?? []).filter((i) => i.toBuy > 0));
  readonly onOrder = computed(() => (this.needs.value()?.items ?? []).filter((i) => i.onOrder > 0));

  /** The order the step is about, read for a caller who may act on it. */
  private readonly orderRead = safeRxResource({
    params: () => {
      const { action, order } = this.now();
      return order && action && mayTake(action, this.held) ? order.id : undefined;
    },
    stream: ({ params: id }) => this.purchaseOrders.get(id),
  });
  readonly order = computed(() => this.orderRead.value() ?? null);
  readonly orderFailed = computed(() => !!this.orderRead.error());

  /** A draft order this line's items were sent to join, and how much it orders once they are in. */
  private readonly joining = signal<{ readonly orderId: string; readonly total: number } | null>(null);
  itemsSentTo(orderId: string, total: number): void {
    this.joining.set({ orderId, total });
  }
  /** The API adds them a moment after it answers; an order started before that would leave them out. */
  readonly stillJoining = computed(() => {
    const [joining, order] = [this.joining(), this.order()];
    return !!joining && order?.id === joining.orderId && order.lines.reduce((sum, l) => sum + l.quantity, 0) < joining.total - 0.0005;
  });

  // ─── what the caller may do ─────────────────────────────────────────────────────────────────
  has(permission: Permission): boolean {
    return this.permissions.has(permission);
  }
  private readonly held = (permission: string): boolean => this.permissions.has(permission);
  readonly canHandOut = computed(() => mayHandOut(this.held));
  readonly canOpenBatches = computed(() => mayOpenBatches(this.held));
  readonly canOpenRequests = computed(() => mayOpenMaterialRequests(this.held));
  readonly seesCost = computed(() => this.has(P.Costing.View));
  readonly canEdit = computed(() => this.has(P.Production.Create));
  /** The API's rule for an extra (`CreateProductionExtraHandler`): an active line that has no run yet. */
  readonly canAddExtra = computed(() => this.isOpen() && !this.isDraft() && this.line()!.runCount === 0 && this.has(P.Extras.Create));
  readonly canBuy = computed(() => BUYABLE.includes(this.status()) && this.has(P.MaterialRequests.Submit));
  /** Buying has taken the step's place: for what the order on the way leaves short, or for a ready line. */
  readonly buyingMore = computed(() => this.buying() && this.canBuy() && this.now().step !== 'buy');
  private readonly startable = injectMayStartOrder();
  readonly mayStartOrder = computed(() => {
    const order = this.order();
    return !!order && this.startable(order);
  });
  /** The step's button, for a caller who may make its call. */
  readonly action = computed(() => {
    const action = this.buyingMore() ? BUY_ACTION : this.now().action;
    if (!action || !mayTake(action, this.held)) return null;
    if (action.id === 'start-order') return this.mayStartOrder() && !this.stillJoining() ? action : null;
    if (action.id === 'receive') return this.order()?.toKitchen ? action : null;
    return action;
  });
  /** The one main button: it belongs to «الآن», and says what a click does at this moment. */
  readonly main = computed(() => {
    const action = this.tab() === 'now' ? this.action() : null;
    return action && { id: action.id, label: this.step()?.label?.() ?? action.label };
  });

  readonly menu = computed<readonly { readonly id: LineMenuId; readonly label: string }[]>(() => {
    if (!this.line()) return [];
    const movesMeals = this.has(P.MealDistributions.Confirm);
    const items: readonly { id: LineMenuId; label: string; on: boolean }[] = [
      { id: 'purchase', label: 'شراء المواد', on: this.canBuy() && this.main()?.id !== 'purchase' },
      { id: 'edit', label: 'تعديل البيانات', on: this.canEdit() },
      { id: 'extra', label: 'مادة إضافية', on: this.canAddExtra() },
      { id: 'other-cost', label: 'تكلفة أخرى', on: this.status() !== 'Cancelled' && this.seesCost() && this.has(P.Costing.Manage) },
      { id: 'meals-out', label: 'نقل وجبات إلى مخزن', on: movesMeals && servingsToMove(this.batches(), 'out') > 0 },
      { id: 'meals-back', label: 'إرجاع وجبات للمطبخ', on: movesMeals && servingsToMove(this.batches(), 'back') > 0 },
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
  readonly moving = signal<MealMoveWay | null>(null);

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
  private readonly step = signal<LineStep | null>(null);
  /** The calls of the line on screen: an answer that comes after another line was opened is written nowhere on it. */
  readonly calls = new RecordCalls(this.id);
  readonly busy = this.calls.busy;
  /** A call is on its way, or the line is being read again and still shows what was just sent: nothing is sent now. */
  readonly settling = computed(() => this.busy() || this.read.isLoading() || this.needs.isLoading() || this.orderRead.isLoading());
  /** The step wants one confirmation, in place: until it is given or taken back, the main button says this. */
  readonly asking = linkedSignal<string, string | null>({ source: () => this.now().step, computation: () => null });
  /** The server's sentence for the last refused action, or what may have happened when its answer was lost. */
  readonly failure = signal<string | null>(null);
  /** The last sentence said about a lost answer: it stays through the reads that follow, until the next action. */
  private lost: string | null = null;
  private readonly afterReread = signal<(() => void) | null>(null);
  /** `done` is what may have happened («البند فُعّل»). Said on the line, or as a toast when it was left; true when it is still on screen. */
  sayLost(done: string, here: () => boolean): boolean {
    const sentence = mayBeDone(done);
    const onScreen = here() && !this.destroyed.destroyed;
    if (onScreen) this.failure.set((this.lost = sentence));
    else this.toast.show(sentence, 'danger');
    return onScreen;
  }
  /** Grows each time a step refuses its own rows, so «الآن» brings the reason into view. */
  readonly refusals = signal(0);
  refusedHere(): void {
    this.failure.set(null);
    this.refusals.update((n) => n + 1);
  }

  private readonly startWith = signal<string | null>(null);
  stepReady(step: LineStep | null): void {
    this.step.set(step);
  }
  runStep(): void {
    if (this.settling()) return;
    if (this.failure() === this.lost) this.failure.set(null);
    void this.step()?.run();
  }

  /** Makes the call, then reads the line again. A refusal shows where `failure` is shown. With no answer the call may have
   * been made: `lost` says what may have happened (`mayBeDone`), and the line is read again to show it. */
  async act<T>(
    call: () => Observable<T>,
    success: string | ((answer: T) => string),
    lost: string,
    after: AfterAct<T> = {},
  ): Promise<void> {
    await this.calls.run(async (here) => {
      this.failure.set(null);
      this.afterReread.set(null);
      try {
        const answer = await firstValueFrom(call(), { defaultValue: null as T });
        this.toast.show(typeof success === 'string' ? success : success(answer), 'success');
        if (!here()) return;
        after.done?.(answer);
        this.reload();
      } catch (e) {
        if (noAnswer(e)) {
          if (!this.sayLost(lost, here)) return;
          this.afterReread.set(after.reread ?? null);
          this.reload();
        } else {
          if (!here()) return;
          this.failure.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
          // The server said no: someone else may have started or received the order.
          if (e instanceof HttpErrorResponse) this.orderRead.reload();
        }
        after.refused?.();
      }
    });
  }

  /** Grows with every reload, for the parts that read for themselves. */
  readonly version = signal(0);
  /** Reads the line again and keeps it on screen meanwhile. */
  reload(): void {
    this.look();
    this.version.update((v) => v + 1);
  }
  private look(): void {
    this.read.reload();
    this.needs.reload();
    this.orderRead.reload();
  }

  constructor() {
    // A card's button is pressed once, when its step is on screen and everything it acts on is read.
    effect(() => {
      const [step, wanted] = [this.step(), this.startWith()];
      if (!wanted || !this.line() || this.settling() || (!step && this.now().action)) return;
      untracked(() => {
        this.startWith.set(null);
        if (this.main()?.id === wanted && !step?.filled) this.runStep();
      });
    });
    // Waits for a read that went through: a line that could not be read says nothing about what was made.
    effect(() => {
      const then = this.afterReread();
      if (!then || !this.line() || this.settling()) return;
      untracked(() => {
        this.afterReread.set(null);
        then();
      });
    });
    // What the API finishes a moment after it answers: a new order, a receipt on its way to the line, items joining a draft.
    const unfinished = computed(() => this.now().step === 'ordering' || this.stillJoining());
    effect((onCleanup) => {
      if (!unfinished()) return;
      const looks = interval(LOOK_EVERY_MS)
        .pipe(take(LOOKS))
        .subscribe({ next: () => !this.editing() && this.look(), complete: () => this.joining.set(null) });
      onCleanup(() => looks.unsubscribe());
    });
    effect(() => {
      const [detail, card] = [this.detail(), this.card()];
      if (!detail || !card) return;
      if (detail.line.sponsorSupplierId) this.reference.resolveSuppliers([detail.line.sponsorSupplierId]);
      const people = [...card.timeline, ...card.runs].map((x) => x.employeeId).filter((x) => x !== null);
      if (people.length) this.reference.resolveEmployeeNames(people);
    });
  }

  sponsorName(id: string | null | undefined): string {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : 'بلا كفيل';
  }
  employeeName(id: string | null): string {
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : 'النظام';
  }
}
