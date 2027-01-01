import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, InjectionToken, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { firstValueFrom, forkJoin, interval, of, take, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, safeToRepeat, wasDone } from '@core/errors/lost-answer';
import { RequestKey, savedBefore } from '@core/errors/request-key';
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
import { madeByPurchase, type SentPurchase } from '../sent-purchase';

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
interface StepCall<T> {
  readonly done?: (answer: T) => void;
  /** The call was refused, or its answer was lost. */
  readonly refused?: () => void;
  /** Its answer was lost, and the line has been read again since: true when the line shows that this very request was made, and
   * what was sent then must not stay ready to send. Asked again after each read until then. */
  readonly reread: () => boolean;
}
/** `once` is the step whose one-time number it is sent with: pressing again is safe while the line still holds that number.
 * `plain` is a step that has none. */
export type AfterAct<T> = StepCall<T> & ({ readonly once: OnceId; readonly plain?: undefined } | { readonly plain: PlainId; readonly once?: undefined });

/** The steps the API does once for each number; every order received has its own. */
export type OnceId = 'buy' | 'extra' | 'other-cost' | 'meals-out' | 'meals-back' | 'leftover' | `receive ${string}`;
/** The steps that carry no number; every order confirmed is a step of its own. */
export type PlainId = 'activate' | 'start' | 'finish' | 'cancel' | `confirm ${string}`;
type StepId = OnceId | PlainId;
/** These are said in their own row (`RowEdits`), and on the line only when it cannot be read and the row is gone. */
const IN_ROWS: readonly StepId[] = ['extra', 'other-cost'];
/** What «المزيد» calls them: their own button, «إضافة», names neither. */
export const ROW_LABELS = { extra: 'مادة إضافية', 'other-cost': 'تكلفة أخرى' } as const;

/** A step whose answer was lost. */
interface LostStep {
  readonly made: () => boolean;
  readonly done: string;
  /** As it was sent, when it carried a number. */
  readonly sent: NumberedStep | null;
}
/** What the line says about one step. */
interface StepSentence {
  readonly id: StepId;
  readonly sentence: string;
  /** Its answer is still not known: other actions leave the sentence. Else the next action takes it away. */
  readonly open: boolean;
  /** Another one each time, so that the same words said again are announced again. */
  readonly key: number;
}
/** A step as it is sent, with its number. */
export interface NumberedStep {
  readonly id: OnceId;
  readonly number: string;
  /** What its button said as it was pressed: the line names the step by it, for the button on screen may be another step's. */
  readonly button: string;
}

/** An added row whose answer was lost. */
export interface SentRow {
  /** The rows there were as it was sent; null when the caller may not read them. */
  readonly known: ReadonlySet<string> | null;
  /** What it has in the list, once it is there. */
  readonly like: Readonly<Record<string, unknown>>;
  /** What may have happened («الصنف أُضيف إلى البند»). */
  readonly done: string;
  /** The row as it was typed, for when it is built again. */
  readonly typed: unknown;
}

/** What the window that made the line has to say as it opens on it. */
export interface LineArrival {
  readonly lineId: string;
  /** What is still missing, in words: a step after the line was refused. */
  readonly missing: string | null;
  /** The draft order its items were sent to join. */
  readonly joining: { readonly orderId: string; readonly total: number } | null;
  /** The purchase that did not go through, or whose answer was lost (`lost`): its number, for the line's own purchase to go on
   * with, what was sent, and what may have happened. */
  readonly purchase: { readonly once: RequestKey; readonly sent: SentPurchase; readonly done: string; readonly lost: boolean } | null;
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
   * when the line has loaded and still waits for it. `arrival` is said once, on its own line, where a refused step says why: shown
   * again, or with another line, it brings nothing. */
  show(id: string | null, run: string | null, startWith: string | null, arrival: LineArrival | null = null): void {
    const opened = id !== this.id();
    const brought = arrival && arrival.lineId === id && arrival !== this.arrived ? arrival : null;
    this.shown.set(id);
    this.run.set(run);
    this.startWith.set(startWith);
    if (opened) this.joining.set(brought?.joining ?? null);
    this.editing.set(false);
    this.buying.set(false);
    this.moving.set(null);
    this.nextAction();
    this.failure.set(brought?.missing ?? null);
    this.asking.set(null);
    if (opened) this.startNumbers(brought);
  }

  // ─── the one-time numbers ───────────────────────────────────────────────────────────────────
  private readonly numbers = new Map<OnceId, RequestKey>();
  /** The number of a step of this line, from the moment the line is opened. It is kept here and not in the step's own part,
   * which is built again after a read that failed. */
  once(id: OnceId): RequestKey {
    let key = this.numbers.get(id);
    if (!key) this.numbers.set(id, (key = new RequestKey()));
    return key;
  }
  /** The added rows whose answer was lost, until a read shows them. */
  readonly sentRows = signal<Readonly<Partial<Record<OnceId, SentRow>>>>({});
  /** The arrival that was shown. */
  private arrived: LineArrival | null = null;
  private startNumbers(arrival: LineArrival | null): void {
    for (const key of this.numbers.values()) key.renew();
    this.sentRows.set({});
    this.lostSteps.set(new Map());
    this.said.set([]);
    if (!arrival) return;
    this.arrived = arrival;
    const { purchase, missing } = arrival;
    if (!purchase) return;
    const { once, sent, done, lost } = purchase;
    this.numbers.set('buy', once);
    this.failure.set(null);
    if (missing) this.say('buy', missing, lost);
    this.watch('buy', { made: () => this.shows(sent, new Set()), done, sent: { id: 'buy', number: once.number, button: BUY_ACTION.label } });
  }

  /** The line shows a purchase that was sent. Items added to a draft are waited for there, as after an answer. */
  shows(sent: SentPurchase, known: ReadonlySet<string>): boolean {
    const made = madeByPurchase(sent, known, this.detail()?.materialRequests ?? []);
    if (made && sent.orderId) this.itemsSentTo(sent.orderId, made.lines.reduce((sum, l) => sum + l.purchaseQty, sent.alreadyOrdered));
    return !!made;
  }

  /** The steps whose answer was lost, each watched by itself until a read shows that it was made, or it is sent again. */
  private readonly lostSteps = signal<ReadonlyMap<StepId, LostStep>>(new Map());
  private watch(id: StepId, step: LostStep | null): void {
    this.lostSteps.update((all) => {
      const next = new Map(all);
      if (step) next.set(id, step);
      else next.delete(id);
      return next;
    });
  }
  /** The last step that a read showed to be made: its part starts over. */
  readonly made = signal<{ readonly id: OnceId } | null>(null);
  /** Once the line shows that a step was made, its number is spent: the next press is a step of its own. */
  private settle(id: StepId, { made, done, sent }: LostStep): void {
    if (!made()) return;
    this.watch(id, null);
    // Closed and opened again meanwhile, the line holds another number, and what is typed now is for that one.
    if (this.holds(sent)) {
      this.once(sent.id).renew();
      if (sent.id === 'buy') this.buying.set(false);
      this.made.set({ id: sent.id });
    }
    this.unsay(id);
    // Another sentence has the line, or another tab hides it.
    if (this.failure() === null && !this.sentences().length && this.tab() === 'now') this.say(id, wasDone(done), false);
    else this.toast.show(wasDone(done), 'info');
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
      { id: 'extra', label: ROW_LABELS.extra, on: this.canAddExtra() },
      { id: 'other-cost', label: ROW_LABELS['other-cost'], on: this.status() !== 'Cancelled' && this.seesCost() && this.has(P.Costing.Manage) },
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
  moveOnce(way: MealMoveWay): RequestKey {
    return this.once(way === 'out' ? 'meals-out' : 'meals-back');
  }
  /** Opened again after it was closed, the section starts over; asked for while it is open, it stays as it is. */
  openMove(way: MealMoveWay): void {
    if (this.moving() !== way) this.moveOnce(way).renew();
    this.moving.set(way);
  }

  /** The shell's part of moving to a tab: the address. */
  tabMoved: (tab: string) => void = () => undefined;
  goTo(tab: string): void {
    this.nextAction();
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
  /** The server's sentence for the last refused action. */
  readonly failure = signal<string | null>(null);
  /** What is said about each step whose answer was lost, beside `failure`: it stays through other actions until its own step is
   * answered, or a read shows that it was made. */
  private readonly said = signal<readonly StepSentence[]>([]);
  readonly allSentences = this.said.asReadonly();
  /** Without those that a row says itself. */
  readonly sentences = computed(() => this.said().filter((s) => !IN_ROWS.includes(s.id)));
  private saidSoFar = 0;
  private say(id: StepId, sentence: string, open: boolean): void {
    const key = ++this.saidSoFar;
    this.said.update((all) => [...all.filter((s) => s.id !== id), { id, sentence, open, key }]);
  }
  /** The step was answered: the line says nothing about it any more. */
  unsay(id: StepId): void {
    this.said.update((all) => (all.some((s) => s.id === id) ? all.filter((s) => s.id !== id) : all));
  }
  /** Another action begins: what was said goes, but not about a step whose answer is still not known. */
  nextAction(): void {
    this.failure.set(null);
    this.dropSettled();
  }
  private dropSettled(): void {
    this.said.update((all) => (all.every((s) => s.open) ? all : all.filter((s) => s.open)));
  }
  /** The line still holds the number the step was sent with: it was not closed and opened again meanwhile. */
  holds(step: NumberedStep | null): step is NumberedStep {
    return !!step && this.once(step.id).holds(step.number);
  }
  /** `done` is what may have happened («البند فُعّل»). Said on the line, or as a toast when it was left or its tab is not the
   * one open; true when the line is still on screen. Pressing again is safe only while the line `holds` the step's number. */
  sayLost(id: StepId, done: string, here: () => boolean, step: NumberedStep | null): boolean {
    const onScreen = here() && !this.destroyed.destroyed;
    const safe = this.holds(step);
    if (onScreen) this.say(id, safe ? safeToRepeat(step.button) : mayBeDone(done), true);
    if (!onScreen || (!safe && this.tab() !== 'now')) this.toast.show(mayBeDone(done), 'danger');
    return onScreen;
  }
  /** Grows each time a step refuses its own rows, so «الآن» brings the reason into view. */
  readonly refusals = signal(0);
  refusedHere(): void {
    this.nextAction();
    this.refusals.update((n) => n + 1);
  }

  private readonly startWith = signal<string | null>(null);
  stepReady(step: LineStep | null): void {
    this.step.set(step);
  }
  runStep(): void {
    if (this.settling()) return;
    this.dropSettled();
    void this.step()?.run();
  }

  /** Makes the call, then reads the line again. A refusal shows where `failure` is shown. With no answer the call may have
   * been made: `lost` says what may have happened (`mayBeDone`), and the line is read again to show it. It is read again too
   * when the API says that the step was saved before. Any answer takes the place of what was said about the step before. */
  async act<T>(
    call: () => Observable<T>,
    success: string | ((answer: T) => string),
    lost: string,
    after: AfterAct<T>,
  ): Promise<void> {
    const { once, reread } = after;
    const id = after.once ?? after.plain;
    // A step with a number is sent by the main button only.
    const step = once ? { id: once, number: this.once(once).number, button: this.main()!.label } : null;
    await this.calls.run(async (here) => {
      this.nextAction();
      try {
        const answer = await firstValueFrom(call(), { defaultValue: null as T });
        this.toast.show(typeof success === 'string' ? success : success(answer), 'success');
        if (!here()) return;
        this.watch(id, null);
        this.unsay(id);
        after.done?.(answer);
        this.reload();
      } catch (e) {
        if (noAnswer(e)) {
          if (!this.sayLost(id, lost, here, step)) return;
          this.watch(id, { made: reread, done: lost, sent: step });
          this.reload();
        } else {
          if (!here()) return;
          this.unsay(id);
          this.failure.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
          // A number that is kept is still watched: it is spent if a read shows the first request after all.
          if (!once || savedBefore(e)) this.watch(id, null);
          if (savedBefore(e)) this.reload();
          // The server said no: someone else may have started or received the order.
          else if (e instanceof HttpErrorResponse) this.orderRead.reload();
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
        // What is still short is bought also while an order of the line is a draft or on its way, as from «المزيد».
        if (wanted === 'purchase' && this.canBuy() && this.now().step !== 'buy' && this.toBuy().length) {
          this.goTo('now');
          return this.buying.set(true);
        }
        if (this.main()?.id === wanted && !step?.filled) this.runStep();
      });
    });
    // Waits for a read that went through: a line that could not be read says nothing about what was made.
    effect(() => {
      const lost = this.lostSteps();
      if (!lost.size || !this.line() || this.settling()) return;
      untracked(() => lost.forEach((step, id) => this.settle(id, step)));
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
