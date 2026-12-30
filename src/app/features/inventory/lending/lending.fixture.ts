import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import type { Provider, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { isObservable, map, NEVER, Observable, of, throwError } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { LendingDetail, LendingItemDetail, LendingSummary } from '@data/inventory/models/lending.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { addDays, plainText, todayCairo } from '@util/date';

export const { View, Manage } = InventoryPermissions.Lending;
export const day = (n: number): string => addDays(todayCairo(), n);
export const LENDINGS = '/api/inventory/lendings';
export const id = (n: number): string => `0193a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** A loan with a family, 5 days late. */
export const loan = (n: number, over: Partial<LendingSummary> = {}): LendingSummary => ({
  id: id(n), number: `LND_00000${n}`, familyId: `f${n}`, beneficiaryId: null, warehouseId: 'w1', purpose: 'بعد كسر', periodType: 'Fixed', periodTypeAr: 'لمدة محددة',
  lentOn: day(-60), expectedReturnDate: day(-5), actualEndDate: null, status: 'Active', statusAr: 'لدى الأسرة', unitCount: 1, openUnitCount: 1, isOverdue: true, isDueSoon: false,
  isOpenFollowUp: false, daysOut: 60, isHistorical: false, receiverName: `مستلم ${n}`, receiverPhone: `0100000000${n}`, isOpening: false, handedOverAtUtc: '2026-01-01T08:00:00Z',
  familyNumber: `BEN_00${n}`, familyNameAr: `أسرة ${n}`, familyPhone: null, memberNameAr: null, devices: [{ nameAr: 'كرسي متحرك', count: 1 }], ...over,
});

export const device = (n: number, over: Partial<LendingItemDetail> = {}): LendingItemDetail => ({
  id: `line${n}`, unitId: `unit${n}`, unitNumber: `AST_00000${n}`, productId: 'p1', productNameAr: 'كرسي متحرك', serialNumber: null, conditionOut: 'Good', conditionOutAr: 'جيد', notesOut: null,
  returnedOn: null, outcome: null, outcomeAr: null, returnId: null, returnNumber: null, conditionIn: null, conditionInAr: null, unitStatus: 'OnLoan', unitStatusAr: 'معار', isOpen: true, ...over,
});

export const detail = (lending: LendingSummary, over: Partial<LendingDetail> = {}): LendingDetail => ({
  lending, receiverNationalId: null, pledgeAttachmentId: null, createdByEmployeeId: 'e1', handedOverByEmployeeId: 'e1', cancelReason: null, notes: null, mergedFromFamilyId: null,
  items: [device(1)], periodChanges: [], returns: [], attachments: [], needs: null, ...over,
});

/** What the wire answers: a body, a status that refuses (`refuse`), or nothing yet (`undefined`). */
export type Answer = (req: HttpRequest<unknown>) => unknown;
export class Refusal {
  /** `said`: the server's sentence, or the whole body of the answer (a refused file); `code`: its error code. */
  constructor(readonly status: number, readonly said: string | Blob, readonly code = 'x') {}
}
/** A page of a longer list. */
export class Rows {
  constructor(readonly rows: readonly unknown[], readonly total: number) {}
}

/** A lending screen over its own services, router and HTTP client; only the wire is faked. `mine`: the person's warehouses, or their answer held back. */
export async function openScreen(screen: Type<unknown>, options: { readonly held?: readonly string[]; readonly query?: string; readonly answer: Answer; readonly path?: string; readonly providers?: readonly Provider[]; readonly mine?: object }) {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  const held = options.held ?? [View, Manage];
  const calls: HttpRequest<unknown>[] = [];
  const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
    calls.push(req);
    if (req.url === '/api/inventory/warehouses/mine') {
      if (isObservable(options.mine)) return options.mine.pipe(map((body) => new HttpResponse({ body })));
      const warehouse = { id: 'w1', code: null, nameAr: 'المخزن الرئيسي', isActive: true, canOperate: true, isKitchenStore: false };
      return of(new HttpResponse({ body: options.mine ?? { hasAll: false, canOperateAll: false, warehouses: [warehouse, { ...warehouse, id: 'w2', nameAr: 'مخزن الفرع' }] } }));
    }
    const said = options.answer(req);
    if (said === undefined) return NEVER;
    if (said instanceof Refusal) return throwError(() => new HttpErrorResponse({ status: said.status, error: typeof said.said === 'string' ? { status: said.status, title: said.code, detail: said.said } : said.said }));
    const body = said instanceof Rows ? said.rows : said;
    const total = said instanceof Rows ? said.total : Array.isArray(said) ? said.length : 0;
    return of(new HttpResponse({ body, headers: new HttpHeaders({ 'X-Total-Count': String(total) }) }));
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: options.path ?? 'inventory/lending', component: screen }, { path: '**', children: [] }]),
      provideHttpClient(),
      { provide: HttpBackend, useValue: { handle } },
      { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)), employeeId: () => 'e1' } },
      { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ...(options.providers ?? []),
    ],
  });
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(`/${(options.path ?? 'inventory/lending').replace(':id', id(1))}${options.query ?? ''}`, screen);
  const el = harness.routeNativeElement!;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
    }
  };
  await settle();
  const words = (e: Element | null | undefined): string => plainText(e?.textContent).replace(/\s+/g, ' ').trim();
  const dialog = (): HTMLElement | null => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1) ?? null;
  type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  /** The control a person reads as `label`, in the open window or in one part of it. */
  const field = (label: string, within: Element | null = dialog()): Control => {
    const all = [...(within?.querySelectorAll('label') ?? [])];
    const named = all.find((l) => words(l) === label) ?? all.find((l) => words(l).startsWith(label));
    const control = named && (named.htmlFor ? document.getElementById(named.htmlFor) : named.querySelector('input'));
    if (!control) throw new Error(`no field «${label}» in ${all.map(words).join(' | ')}`);
    return control as Control;
  };
  return {
    el, calls, settle, words, dialog, field,
    /** Types or chooses `value` in it. */
    fill: async (label: string, value: string, within?: Element | null): Promise<void> => {
      const control = field(label, within);
      control.value = value;
      control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
      await settle();
    },
    /** Chooses a file, as from the phone or the computer. */
    attach: async (name: string): Promise<void> => {
      const input = dialog()!.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['%PDF'], name, { type: 'application/pdf' })] });
      input.dispatchEvent(new Event('change'));
      await settle();
    },
    rows: (): string[] => [...el.querySelectorAll('tbody tr')].map(words),
    sent: (method: string): HttpRequest<unknown>[] => calls.filter((c) => c.method === method),
    /** Presses the button a person reads as `name`, in `within`. */
    press: async (name: string, within: Element | null = el): Promise<void> => {
      const all = [...(within?.querySelectorAll<HTMLElement>('button, a') ?? [])];
      const named = all.filter((b) => (b.getAttribute('aria-label') ?? words(b)) === name);
      // A choice may have the name of the button that does it («تمديد»): the button is meant.
      const found = named.find((b) => b.getAttribute('role') !== 'radio') ?? named[0] ?? all.find((b) => words(b).startsWith(name));
      if (!found) throw new Error(`no button «${name}» in ${all.map(words).join(' | ')}`);
      found.click();
      await settle();
    },
  };
}
