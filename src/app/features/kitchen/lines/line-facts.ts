import { computed, inject, type Signal } from '@angular/core';
import { forkJoin, map } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineLeftover, MaterialRequestSummary, MealBatchSummary, ProductionLineSummary } from '@data/kitchen/models/kv2.model';
import { safeRxResource } from '@util/safe-resource';
import { lineNow, type LineNow, type LineNowFacts, lineOrders, lineStatus, type LineStepId } from './line-now';

/** The most rows the API answers with on the kitchen's unpaged lists. */
const API_LIMIT = 500;

/** Rows of many lines. Not `whole`: the API stopped at its limit, so a line with no row here may still have one. */
export interface WholeRead<T> {
  readonly rows: readonly T[];
  readonly whole: boolean;
}

export function wholeRead<T>(...reads: readonly (readonly T[])[]): WholeRead<T> {
  return { rows: reads.flat(), whole: reads.every((r) => r.length < API_LIMIT) };
}

/** What `lineNow` asks about and the lines' own read does not say. `null`: not read (yet), or the caller may not. */
export interface LineReads {
  readonly requests: WholeRead<MaterialRequestSummary> | null;
  readonly leftovers: WholeRead<LineLeftover> | null;
  readonly batches: WholeRead<MealBatchSummary> | null;
}

function ofLine<T extends { readonly lineId: string | null }>(read: WholeRead<T> | null, lineId: string): readonly T[] | null {
  const own = read?.rows.filter((r) => r.lineId === lineId) ?? [];
  return own.length || read?.whole ? own : null;
}

/** What a line of a list needs now, by `lineNow`; `null` while a fact it depends on is not known, so nothing is guessed. */
export function lineNext(line: ProductionLineSummary, reads: LineReads): LineNow | null {
  const now = (facts: Partial<LineNowFacts>) => lineNow({ status: line.status, orders: [], leftovers: false, mealsLeft: 0, ...facts });
  switch (lineStatus(line.status)) {
    case 'AwaitingMaterials': {
      const requests = ofLine(reads.requests, line.id);
      return requests && now({ orders: lineOrders(requests) });
    }
    case 'Produced': {
      const leftovers = ofLine(reads.leftovers, line.id);
      if (leftovers?.length) return now({ leftovers: true });
      const batches = ofLine(reads.batches, line.id);
      return leftovers && batches && now({ mealsLeft: batches.reduce((n, b) => n + b.remaining, 0) });
    }
    default:
      return now({});
  }
}

const NEEDS: Readonly<Record<LineStepId, string>> = {
  activate: 'تفعيل البند',
  buy: 'شراء المواد الناقصة',
  ordering: 'يُنشأ أمر الشراء الآن',
  'start-order': 'بدء تنفيذ أمر الشراء',
  receive: 'استلام المواد',
  start: 'المواد مكتملة',
  finish: 'تسجيل ما أُنتج',
  return: 'مواد متبقية لم تُرجع',
  done: 'لا شيء',
  cancelled: 'لا شيء',
};

export function lineNeed(line: ProductionLineSummary, now: LineNow | null): string {
  if (!now) return lineStatus(line.status) === 'Produced' ? 'اكتمل الإنتاج' : 'تنتظر المواد';
  return now.step === 'done' && now.action ? 'وجبات جاهزة للصرف' : NEEDS[now.step];
}

export interface LineFacts {
  next(line: ProductionLineSummary): LineNow | null;
  readonly loading: Signal<boolean>;
  readonly failed: Signal<boolean>;
  reload(): void;
}

/**
 * The facts of the lines on screen, for a list whose read has only their status. Each is one read of what is open now for
 * every line, never one per row, and is made only while a line on screen depends on it. Call it in an injection context.
 */
export function lineFacts(lines: Signal<readonly ProductionLineSummary[]>): LineFacts {
  const production = inject(KitchenProductionApiService);
  const mealsOut = inject(KitchenMealsOutApiService);
  const permissions = inject(PermissionService);
  const some = (status: string) => lines().some((l) => lineStatus(l.status) === status) || undefined;

  // A finished or cancelled request has no order to wait for.
  const requests = safeRxResource({
    params: () => (permissions.has(KitchenPermissions.MaterialRequests.View) ? some('AwaitingMaterials') : undefined),
    stream: () =>
      forkJoin([production.materialRequests({ status: 'Submitted' }), production.materialRequests({ status: 'PartiallyFulfilled' })]).pipe(map((r) => wholeRead(...r))),
  });
  const leftovers = safeRxResource({
    params: () => some('Produced'),
    stream: () => production.lineLeftovers().pipe(map((r) => wholeRead(r))),
  });
  // Every batch with meals left: an expired one still has them, as in the line's window.
  const batches = safeRxResource({
    params: () => (permissions.has(KitchenPermissions.Stock.View) ? some('Produced') : undefined),
    stream: () => forkJoin([mealsOut.batches({ status: 'Available' }), mealsOut.batches({ status: 'Expired' })]).pipe(map((r) => wholeRead(...r))),
  });
  const all = [requests, leftovers, batches];
  const reads = computed<LineReads>(() => ({ requests: requests.value() ?? null, leftovers: leftovers.value() ?? null, batches: batches.value() ?? null }));
  return {
    next: (line) => lineNext(line, reads()),
    loading: computed(() => all.some((r) => r.isLoading())),
    failed: computed(() => all.some((r) => !!r.error())),
    reload: () => all.forEach((r) => r.reload()),
  };
}
