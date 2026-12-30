import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { type CreateAddress, mayCreate } from '@core/nav/create-type-rules';
import { CREATE_TYPES, type CreateTypeId } from '@core/nav/create-types';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { KitchenHomeApiService } from '@data/kitchen/kitchen-home-api';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenDecision } from '@data/kitchen/models/kv2.model';
import { injectMayStartOrder } from '@data/kitchen/purchase-order-start';
import { type ActionTile, AmsActionTiles } from '@ui/action-tiles/action-tiles';
import type { AttentionAction, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsModuleHome } from '@ui/module-home/module-home';
import { AmsStatCard, type StatTone } from '@ui/stat-card/stat-card';
import { isolate, longDateCairo, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { readJson, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';
import { lineAddress } from '../lines/line-address';
import type { LineActionId } from '../lines/line-now';
import { KitchenLineWindow } from '../lines/line-window';
import { withinHours } from '../shared/expiry-hours';
import { decisionStep, type DecisionStep, type DraftOrder, mayOpenLine, mayReadOrder } from './decision-step';
import { isPostponed, postpone, type Postponed, postponedFrom, postponedKey } from './postponed';

interface Address {
  readonly path: string;
  readonly query: Record<string, string>;
}

interface QuickButton {
  readonly tile: ActionTile;
  readonly create: CreateAddress;
}

interface Figure {
  readonly key: string;
  readonly label: string;
  /** `null` = not read (yet, or the read failed). */
  readonly value: string | null;
  readonly unit: string;
  readonly caption: string;
  readonly tone: StatTone;
  readonly to: Address | null;
}

const { Production, Purchases } = KitchenPermissions;

const typeOf = (id: CreateTypeId): CreateAddress => CREATE_TYPES.find((t) => t.id === id)!;
/** Not among the app's create types: «أمر شراء» there is the inventory's, with its own permission and page. */
const KITCHEN_ORDER: CreateAddress = { permission: Purchases.Manage, path: '/kitchen/supply', query: { tab: 'purchase-orders', new: '1' } };

/** Each opens a window that has its own address, on the page that owns it. The words are the kitchen's own. */
const QUICK: readonly QuickButton[] = [
  { tile: { id: 'line', icon: 'chef', title: 'بند إنتاج جديد', line: 'وجبة بعدد حصص وتاريخ', tone: 'none' }, create: typeOf('production-line') },
  { tile: { id: 'hand-out', icon: 'utensils', title: 'صرف وجبات', line: 'من الوجبات الجاهزة', tone: 'none' }, create: typeOf('meal-distribution') },
  { tile: { id: 'order', icon: 'truck', title: 'أمر شراء جديد', line: 'مواد لمخازن المطبخ', tone: 'none' }, create: KITCHEN_ORDER },
  { tile: { id: 'waste', icon: 'trash', title: 'هدر جديد', line: 'حصص تلفت أو لم تُصرف', tone: 'none' }, create: typeOf('meal-waste') },
];

/**
 * «المطبخ» (association_docs#103): four quick buttons, then «بانتظار قرارك» as one list, then four figures of today. A decision
 * (`GET /api/kitchen/decisions`, most urgent first, 20 at most) has one button: it opens the right window at its step, or starts
 * a draft order from the row. «تأجيل للغد» is this browser's own (`postponed.ts`). A line's window opens here (`?open=<id>`).
 */
@Component({
  selector: 'app-kitchen-home-page',
  imports: [AmsActionTiles, AmsButton, AmsLoadError, AmsModuleHome, AmsStatCard, KitchenLineWindow],
  template: `
    <ams-module-home
      #view
      heading="المطبخ"
      [subheading]="day()"
      tasksHeading="بانتظار قرارك"
      [tasksCount]="waiting()"
      [tasks]="tasks()"
      [loading]="decisions.isLoading()"
      [failed]="!!decisions.error()"
      failedText="تعذّر تحميل ما ينتظر قرارك."
      [emptyText]="emptyText()"
      figuresHeading="أرقام اليوم"
      (acted)="act($event.item.id, $event.action)"
      (retried)="reread()"
    >
      @if (quick().length) {
        <ams-action-tiles homeQuick label="إضافة سريعة" [tiles]="quick()" (picked)="add($event)" />
      }
      <!-- True only of a list that shows all it has. -->
      @if (shown().length && unsent() > 0 && view.allShown()) {
        <span homeNotes data-testid="home-more">المعروض أهم {{ number(shown().length) }} من {{ number(waiting()) }}. يظهر الباقي بعد إنجاز المعروض.</span>
      }
      @if (hidden() > 0) {
        <ams-button homeNotes variant="ghost" (click)="keep({})" data-testid="home-postponed">إظهار المؤجلة ({{ number(hidden()) }})</ams-button>
      }
      @for (f of figures(); track f.key) {
        <ams-stat-card [label]="f.label" [value]="f.value" [unit]="f.unit" [caption]="f.caption" [tone]="f.tone" [link]="f.to?.path ?? null" [linkQuery]="f.to?.query ?? null" [attr.data-testid]="'home-figure-' + f.key" />
      }
      @if (home.error() || facets.error()) {
        <ams-load-error class="wide" [compact]="true" message="تعذّر تحميل بعض الأرقام." (retried)="rereadFigures()" data-testid="home-figures-failed" />
      }
    </ams-module-home>

    <app-kitchen-line-window [lineId]="openLine()" [tab]="line.tab()" [run]="line.run()" [startAction]="startWith()" (tabChange)="line.moveTo($event)" (closed)="closeLine()" />
  `,
  styles: `
    .wide { grid-column: 1 / -1; }
  `,
})
export class KitchenHomePage {
  private readonly api = inject(KitchenHomeApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly orderWindow = inject(PURCHASE_ORDER_WINDOW);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly number = number;
  private readonly has = (p: string): boolean => this.permissions.has(p);
  private readonly startable = injectMayStartOrder();

  /** Cairo's; read again with the page, which may stay open past midnight. */
  private readonly today = signal(todayCairo());
  protected readonly day = computed(() => (this.today() ? longDateCairo() : ''));

  // ─── the reads ───
  protected readonly decisions = safeRxResource({ params: () => true, stream: () => this.api.decisions() });
  protected readonly home = safeRxResource({ params: () => this.today(), stream: ({ params }) => this.api.home(params, params, 'day') });
  protected readonly facets = safeRxResource({ params: () => (this.has(Production.View) ? true : undefined), stream: () => this.production.lineFacets() });
  /** Which draft orders this person may start: a decision does not say who raised its order. */
  private readonly drafts = safeRxResource({
    params: () => (mayReadOrder(this.has) && this.decisions.value()?.items.some((d) => d.kind === 'PoAwaitingSend') ? true : undefined),
    stream: () => this.orders.list({ status: 'Draft', kitchen: 'true' }),
  });

  /** Something may have been done: what waits and every figure. */
  protected reread(): void {
    this.today.set(todayCairo());
    this.decisions.reload();
    this.drafts.reload();
    this.rereadFigures();
  }
  protected rereadFigures(): void {
    this.home.reload();
    this.facets.reload();
  }

  // ─── the quick buttons ───
  private readonly quickButtons = computed(() => QUICK.filter((q) => mayCreate(q.create, this.has)));
  protected readonly quick = computed(() => this.quickButtons().map((q) => q.tile));
  protected add(id: string): void {
    const button = this.quickButtons().find((q) => q.tile.id === id);
    if (button) this.go(button.create);
  }
  private go({ path, query }: { readonly path: string; readonly query: Readonly<Record<string, string>> }): void {
    void this.router.navigate([path], { queryParams: query });
  }

  // ─── postponed to tomorrow ───
  private readonly storageKey = computed(() => {
    const id = this.permissions.employeeId();
    return id ? postponedKey(id) : null;
  });
  private readonly postponed = linkedSignal<Postponed>(() => {
    const key = this.storageKey();
    return key ? postponedFrom(readJson<unknown>(key, null)) : {};
  });
  protected keep(postponed: Postponed): void {
    this.postponed.set(postponed);
    const key = this.storageKey();
    if (key) writeJson(key, postponed);
  }

  // ─── what waits ───
  protected readonly shown = computed(() => (this.decisions.value()?.items ?? []).filter((d) => !isPostponed(this.postponed(), d.key, this.today())));
  protected readonly hidden = computed(() => (this.decisions.value()?.items.length ?? 0) - this.shown().length);
  /** The API counts every decision and sends the 20 most urgent. */
  protected readonly unsent = computed(() => {
    const read = this.decisions.value();
    return read ? Math.max(0, read.total - read.items.length) : 0;
  });
  /** The postponed ones aside; not said when they are all there is, for that is not «nothing waits». */
  protected readonly waiting = computed(() => {
    if (!this.decisions.value()) return null;
    const count = this.shown().length + this.unsent();
    return count === 0 && this.hidden() > 0 ? null : count;
  });
  protected readonly emptyText = computed(() => {
    if (this.unsent() > 0) return `أجّلت كل المعروض، وما زال ${number(this.unsent())} غيره ينتظر.`;
    return this.hidden() > 0 ? 'كل ما ينتظرك مؤجل إلى الغد.' : 'لا شيء ينتظر قرارك الآن.';
  });

  private readonly steps = computed(() => new Map(this.shown().map((d) => [d.key, decisionStep(d, this.has, this.draftOf(d))] as const)));
  private draftOf(d: KitchenDecision): DraftOrder {
    if (this.drafts.error()) return 'other';
    const drafts = this.drafts.value();
    if (!drafts) return mayReadOrder(this.has) ? 'unknown' : 'other';
    return drafts.some((o) => o.id === d.entityId && this.startable(o)) ? 'startable' : 'other';
  }

  protected readonly tasks = computed<readonly AttentionItem[]>(() => this.shown().map((d) => this.task(d, this.steps().get(d.key) ?? null)));
  private task(d: KitchenDecision, step: DecisionStep | null): AttentionItem {
    // A line's detail has its name only; an order's and a batch's have the number already.
    const numbered = !d.entityNumber || d.detailAr.includes(d.entityNumber);
    const later: AttentionAction = { id: 'later', label: 'تأجيل للغد', variant: 'secondary' };
    return {
      id: d.key,
      title: d.titleAr,
      meta: numbered ? d.detailAr : `${d.detailAr} · ${isolate(d.entityNumber!)}`,
      ...(d.severity === 'Danger' ? { tag: 'عاجل', tagTone: 'danger' as const } : {}),
      actions: step ? [{ id: 'step', label: step.label, variant: 'primary' }, later] : [later],
      // One order at a time, and none from a row that is being read again.
      busy: step?.do === 'start' && (this.starting() || this.decisions.isLoading()),
      problem: this.refused()?.key === d.key ? this.refused()!.text : null,
    };
  }

  protected act(key: string, action: string): void {
    const d = this.shown().find((x) => x.key === key);
    if (!d) return;
    if (action === 'later') {
      this.today.set(todayCairo());
      this.keep(postpone(this.postponed(), key, this.today()));
      this.toast.show('أُجّل حتى الغد.', 'info');
      return;
    }
    const step = this.steps().get(key);
    switch (step?.do) {
      case 'line':
        this.startWith.set(step.action);
        return this.line.show(step.id);
      case 'order':
        return this.orderWindow.open(step.id, { changed: () => this.reread(), closed: () => this.reread() });
      case 'start':
        return void this.start(d, step.id);
      case 'go':
        return this.go(step);
    }
  }

  // ─── «تأكيد الأمر» from the row ───
  private readonly starting = signal(false);
  /** The last start the server refused, said on its row. */
  private readonly refused = signal<{ readonly key: string; readonly text: string } | null>(null);
  private async start(d: KitchenDecision, orderId: string): Promise<void> {
    if (this.starting()) return;
    this.starting.set(true);
    this.refused.set(null);
    try {
      await firstValueFrom(this.orders.send(orderId));
      this.toast.show(d.entityNumber ? `تأكَّد أمر الشراء ${isolate(d.entityNumber)}.` : 'تأكَّد أمر الشراء.', 'success');
      this.reread();
    } catch (error: unknown) {
      this.refused.set({ key: d.key, text: error instanceof HttpErrorResponse ? this.errors.refusalFor(error) : 'حدث خطأ.' });
    } finally {
      this.starting.set(false);
    }
  }

  // ─── the line's window ───
  protected readonly line = lineAddress();
  protected readonly startWith = signal<LineActionId | null>(null);
  /** An address may name a line to someone who may not read lines. */
  protected readonly openLine = computed(() => (mayOpenLine(this.has) ? this.line.id() : null));
  protected closeLine(): void {
    this.line.close();
    this.startWith.set(null);
    this.reread();
  }

  // ─── the figures ───
  protected readonly figures = computed<readonly Figure[]>(() => {
    const home = this.home.value();
    const kpis = home?.kpis;
    // Of today's lines, as the list it opens; `producedToday` counts other days' lines too.
    const made = kpis?.producedOfPlannedToday;
    const ready = home?.readyMeals;
    const byStatus = this.facets.value()?.facets['status'];
    const expiring = ready?.batchesExpiring ?? 0;
    const list = (path: string, tab: string, more: Record<string, string> = {}): Address | null => (canOpen(path, this.has, tab) ? { path, query: { tab, ...more } } : null);
    return [
      {
        key: 'today',
        label: 'حصص اليوم',
        value: made ? number(made.value) : null,
        unit: kpis && made ? `من ${number(kpis.plannedToday.value)}` : '',
        caption: 'المنتج من المخطط',
        tone: 'neutral',
        to: list('/kitchen/production', 'lines'),
      },
      // The count of lines is a read of the lines: without it there is no figure to show.
      ...(this.has(Production.View)
        ? [{ key: 'waiting', label: 'بنود تنتظر المواد', value: byStatus ? number(byStatus['AwaitingMaterials'] ?? 0) : null, unit: '', caption: 'لا يبدأ إنتاجها بعد', tone: 'neutral', to: list('/kitchen/production', 'lines', { list: 'waiting' }) } as const]
        : []),
      { key: 'ready', label: 'وجبات جاهزة', value: ready ? number(ready.servingsOnHand) : null, unit: '', caption: 'حصص متاحة للصرف', tone: 'neutral', to: list('/kitchen/meals', 'batches') },
      { key: 'expiring', label: `تنتهي ${withinHours(ready?.expiringHours)}`, value: ready ? number(expiring) : null, unit: '', caption: 'دفعات تحتاج الصرف', tone: expiring > 0 ? 'warning' : 'neutral', to: list('/kitchen/meals', 'batches', { list: 'soon' }) },
    ];
  });
}
