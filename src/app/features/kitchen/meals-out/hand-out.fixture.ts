import { onTestFinished } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type Provider, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import type { MealBatchSummary, MealDistributionLineItem, MealDistributionSummary, MealWasteSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** The records of the hand-out, ready-meals and waste specs and the services around them; the API itself is faked at the HTTP edge. */
export const HAND_OUT_ID = '0193a000-0000-7000-8000-000000000042';
export const HAND_OUTS = '/api/kitchen/meal-distributions';
export const BATCHES = '/api/kitchen/meal-batches';
export const WASTE = '/api/kitchen/meal-waste';

const P = 'Kitchen.MealDistributions';
export const VIEW = `${P}.View`;
export const CREATE = `${P}.Create`;
export const CONFIRM = `${P}.Confirm`;
export const CANCEL = `${P}.Cancel`;
export const DELETE = `${P}.Delete`;
export const OVERRIDE = `${P}.OverrideBatch`;
/** What the seeded roles hold of the hand-outs (`KitchenRoleSeeder.cs`). */
export const COOK: readonly string[] = ['Kitchen.Meals.View', 'Kitchen.Stock.View', VIEW, CREATE, CONFIRM];
export const MANAGER: readonly string[] = [...COOK, CANCEL, OVERRIDE];

let seq = 0;
export function handOutLine(over: Partial<MealDistributionLineItem> = {}): MealDistributionLineItem {
  return {
    id: `line-${++seq}`, mealId: 'm1', mealNameAr: 'عدس بالخضار', familyId: null, requested: 10, dispatched: 0, delivered: null,
    overrideBatchId: null, allocations: [], supplierId: null, supplierNameAr: null, ...over,
  };
}

export function handOut(over: Partial<MealDistributionSummary> = {}): MealDistributionSummary {
  const lines = over.lines ?? [handOutLine()];
  const delivered = lines.every((l) => l.delivered === null) ? null : lines.reduce((n, l) => n + (l.delivered ?? 0), 0);
  return {
    id: HAND_OUT_ID, number: 'KMD_000212', mode: 'Bulk', recipientNote: 'مسجد الرحمة', plannedDate: '2026-12-25', actualDate: null, status: 'Draft',
    receiverName: null, shortfallReason: null, cancelReason: null, dispatchedAtUtc: null, requested: lines.reduce((n, l) => n + l.requested, 0),
    dispatched: lines.reduce((n, l) => n + l.dispatched, 0), delivered, proofFileName: null, ...over, lines,
  };
}

export function mealBatch(over: Partial<MealBatchSummary> = {}): MealBatchSummary {
  return {
    id: 'b1', number: 'KMB_000062', mealId: 'm1', mealNameAr: 'عدس بالخضار', lineId: 'pl1', lineNumber: 'KPO_000140', sponsorSupplierId: null,
    producedAtUtc: '2026-12-25T08:00:00Z', useByUtc: '2026-12-26T08:00:00Z', produced: 100, distributed: 38, wasted: 0, remaining: 62, unitCost: null,
    status: 'Available', hoursLeft: 20, materialsUnitCost: null, otherUnitCost: null, lineNameAr: null, inWarehouse: 0, ...over,
  };
}

export function mealWaste(over: Partial<MealWasteSummary> = {}): MealWasteSummary {
  return {
    id: 'w1', number: 'KMX_000009', mealBatchId: 'b1', batchNumber: 'KMB_000062', lineId: 'pl1', quantity: 3, reason: 'Spoiled', notes: null, employeeId: 'e1',
    sourceDistributionId: null, createdAtUtc: '2026-12-25T09:00:00Z', ...over,
  };
}

/** The API's refusal, as it sends it. */
export const refusal = (title: string, detail: string) => ({ body: { type: 'about:blank', title, status: 409, detail }, options: { status: 409, statusText: 'Conflict' } });

export function handOutProviders(held: readonly string[]): Provider[] {
  const meals = new Map([['m1', { id: 'm1', nameAr: 'عدس بالخضار' }], ['m2', { id: 'm2', nameAr: 'أرز بالدجاج' }]]);
  const families = new Map([['f1', { id: 'f1', number: 'BEN_000007', fullNameAr: 'سعاد علي' }], ['f2', { id: 'f2', number: 'BEN_000008', fullNameAr: 'منى حسن' }]]);
  return [
    provideHttpClient(),
    provideHttpClientTesting(),
    { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
    { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    {
      provide: ReferenceStore,
      useValue: {
        activeMeals: signal(meals), beneficiaries: signal(families), suppliers: signal(new Map([['s1', { id: 's1', nameAr: 'أحمد سالم' }]])),
        resolveBeneficiaries: () => undefined, resolveSuppliers: () => undefined, employeeNames: signal(new Map([['e1', { id: 'e1', fullNameAr: 'سارة محمود' }]])),
        resolveEmployeeNames: () => undefined,
        searchSuppliers: () => Promise.resolve([{ id: 's1', nameAr: 'أحمد سالم', supplierType: 'IndividualDonor', isActive: true }]),
      },
    },
  ] as Provider[];
}

/** jsdom has no `matchMedia`; `phone` answers as a phone does, for that one test: the spec files of one worker share the window. */
export function screen(phone = false): void {
  window.matchMedia = ((q: string) => ({ matches: phone, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  if (phone) onTestFinished(() => screen());
}

/** The page as a person reads it: one space between words. */
export const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** What is on the screen, by its test id, its label or the words on it. */
export function reader(root: () => ParentNode, render: () => Promise<void>) {
  const all = <T extends Element>(selector: string): T[] => [...root().querySelectorAll<T>(selector)];
  const byId = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const field = (label: string, nth = 0): HTMLInputElement => {
    // A picker that has its answer keeps the label and drops the box: only the boxes still there count.
    const boxes = all<HTMLLabelElement>('label')
      .filter((l) => words(l) === label)
      .map((l) => root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`))
      .filter((b): b is HTMLInputElement => !!b);
    if (!boxes[nth]) throw new Error(`no field «${label}» (${nth})`);
    return boxes[nth];
  };
  const buttons = (): string[] => all<HTMLButtonElement>('button').map(words).filter(Boolean);
  return {
    all,
    byId,
    field,
    buttons,
    has: (label: string): boolean => all('label').some((l) => words(l) === label),
    press: async (name: string, nth = 0): Promise<void> => {
      const button = all<HTMLButtonElement>('button').filter((b) => words(b) === name)[nth];
      if (!button) throw new Error(`no button «${name}» (${nth}) in ${buttons().join(' | ')}`);
      button.click();
      await render();
    },
    type: async (input: HTMLInputElement, value: string): Promise<void> => {
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      await render();
    },
    /** Searches in a picker and takes its first answer (`answer` flushes the search when it is a call). */
    choose: async (label: string, nth: number, answer?: () => void): Promise<void> => {
      const input = field(label, nth);
      input.dispatchEvent(new Event('focus'));
      input.value = 'س';
      input.dispatchEvent(new Event('input'));
      await new Promise((r) => setTimeout(r, 320)); // the picker waits for the typing to stop
      answer?.();
      await render();
      const option = root().querySelector<HTMLElement>('[role="option"]');
      if (!option) throw new Error(`«${label}» offers nothing`);
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await render();
    },
  };
}
