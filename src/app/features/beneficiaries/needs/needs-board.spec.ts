import { HttpErrorResponse, HttpHeaders, HttpResponse } from '@angular/common/http';
import { Component, input, output } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { NEVER, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { NeedBoardFilter, NeedDto, NeedFacets, NeedTurn } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { NeedEditor } from './need-editor';
import { NeedPressRunner } from './need-press';
import { NeedWindow } from './need-window';
import { NeedsBoardPage } from './needs-board';

@Component({ selector: 'app-need-window', template: '' })
class WindowStub {
  readonly needId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
  readonly deleted = output<void>();
  readonly editRequested = output<NeedDto>();
  readonly copyRequested = output<NeedDto>();
  readonly expenseRequested = output<string>();
  familyId(): string | null {
    return null;
  }
  readonly reload = (): undefined => undefined;
}

@Component({ selector: 'app-need-editor', template: '' })
class EditorStub {
  readonly saved = output<{ id: string } | null>();
  readonly add = (): undefined => undefined;
  readonly edit = (): undefined => undefined;
  readonly copy = (): undefined => undefined;
}

let seq = 0;
function need(turn: NeedTurn, over: Partial<NeedDto> = {}): NeedDto {
  const n = ++seq;
  const draft = turn !== 'Done';
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    number: `NED-${n}`,
    familyNameAr: 'أسرة محمود',
    beneficiaryNameAr: null,
    kind: 'Finance',
    kindAr: 'مالي',
    categoryAr: 'إيجار',
    itemNameAr: null,
    unitNameAr: null,
    quantity: null,
    amount: 100,
    priority: 'Normal',
    priorityAr: 'عادي',
    status: draft ? 'Draft' : 'Completed',
    statusAr: draft ? 'مسودة' : 'مكتمل',
    tags: [],
    missing: turn === 'Step' ? ['المبلغ'] : [],
    completedByDocType: null,
    completedByDocId: null,
    createdAtUtc: '2026-12-01T00:00:00Z',
    turn,
    waitsFor: turn === 'Other' ? 'Finance' : null,
    ...over,
  } as NeedDto;
}

const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('NeedsBoardPage', () => {
  let rows: Record<NeedTurn, NeedDto[]>;
  let broken: NeedTurn | null;
  let waiting: boolean;
  /** What the read of the whole ready group (more rows than a step) answers, when not the rows themselves. */
  let wholeRead: (() => Observable<never>) | null;
  let totals: Partial<Record<NeedTurn, number>>;
  let asked: { turn: NeedTurn; page: number }[];
  let fixture: ComponentFixture<NeedsBoardPage>;
  let granted: (permission: string) => boolean;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const executeAll = (): HTMLButtonElement | null => el().querySelector('[data-testid="needs-execute-all"] button');
  const group = (turn: NeedTurn): HTMLElement | null => el().querySelector(`[data-testid="needs-group-${turn}"]`);
  /** Past the page's wait of 250 ms after a change, on the test's own clock: a slow navigation cannot outlast it. */
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(300);
    fixture.detectChanges();
  };

  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    vi.useFakeTimers();
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    seq = 0;
    rows = { Now: [need('Now'), need('Now'), need('Now')], Step: [need('Step'), need('Step')], Other: [need('Other')], Done: [need('Done')] };
    totals = {};
    broken = null;
    waiting = false;
    wholeRead = null;
    asked = [];
    granted = () => true;
    const api: Partial<NeedsApiService> = {
      board: (filter: NeedBoardFilter, page: number, size: number) => {
        const turn = filter.turn as NeedTurn;
        asked.push({ turn, page });
        if (waiting) return NEVER;
        if (wholeRead && size > 20) return wholeRead();
        if (turn === broken) return throwError(() => new Error('down'));
        const all = rows[turn];
        return of(new HttpResponse({ body: all.slice(page * size, (page + 1) * size), headers: new HttpHeaders({ 'X-Total-Count': String(totals[turn] ?? all.length) }) }));
      },
      facets: () => of({ byTurn: { Now: rows.Now.length, Step: rows.Step.length, Other: rows.Other.length, Done: rows.Done.length }, total: 7 } as NeedFacets),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: NeedsApiService, useValue: api },
        { provide: PermissionService, useValue: { has: (p: string) => granted(p) } },
        { provide: ErrorDisplayService, useValue: { messageFor: (e: HttpErrorResponse) => (e.error as { detail?: string } | null)?.detail ?? 'خطأ' } },
      ],
    });
    TestBed.overrideComponent(NeedsBoardPage, { remove: { imports: [NeedWindow, NeedEditor] }, add: { imports: [WindowStub, EditorStub] } });
  });

  it('shows three groups by whose turn it is, and counts them in the sentence', async () => {
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(text(group('Now')?.querySelector('h2') ?? null)).toBe('جاهزة للتنفيذ');
    expect(text(group('Step')?.querySelector('h2') ?? null)).toBe('ينقصها شيء منك');
    expect(text(group('Other')?.querySelector('h2') ?? null)).toBe('عند غيرك');
    expect(group('Done')).toBeNull();
    expect(group('Now')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(3);
    expect(group('Step')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(2);
    expect(text(el().querySelector('[data-testid="needs-summary"]'))).toBe('ثلاثة جاهزة الآن، واثنان ينقصهما شيء منك.');
    expect(asked.map((a) => a.turn).sort()).toEqual(['Now', 'Other', 'Step']);
  });

  it('sends every ready need of the first group to one confirmation', async () => {
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    const all = el().querySelector<HTMLButtonElement>('[data-testid="needs-execute-all"] button');
    expect(text(all)).toBe('تنفيذ الثلاثة معًا');
    all?.click();
    const request = TestBed.inject(NeedPressRunner).request();
    expect(request?.mode).toBe('execute');
    expect(request?.needs.map((n) => n.number)).toEqual(rows.Now.map((n) => n.number));
    request?.answer(null);
  });

  it('sends every ready need, those not on screen too, and its number is what it sends', async () => {
    rows.Now = Array.from({ length: 45 }, () => need('Now'));
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(group('Now')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(20);
    expect(text(executeAll())).toBe('تنفيذ الكل معًا (45)');
    executeAll()?.click();
    await settle();
    const request = TestBed.inject(NeedPressRunner).request();
    expect(request?.needs.length).toBe(45);
    expect(request?.needs.map((n) => n.id)).toEqual(rows.Now.map((n) => n.id));
    request?.answer(null);
  });

  it('never sends a need the caller cannot execute, and says no number it is not sure of', async () => {
    // Finance chooses the account: who spends without seeing the accounts cannot execute a need that lacks one.
    granted = (p) => p !== 'Finance.Transactions.View';
    rows.Now = Array.from({ length: 45 }, (_, i) => need('Now', i === 42 ? { missing: ['الحساب'] } : {}));
    const refused = rows.Now[42].id;
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(text(executeAll())).toBe('تنفيذ الجاهز معًا');
    executeAll()?.click();
    await settle();
    const request = TestBed.inject(NeedPressRunner).request();
    expect(request?.needs.length).toBe(44);
    expect(request?.needs.map((n) => n.id)).not.toContain(refused);
    request?.answer(null);
  });

  it('sends nothing when the rest cannot be read, says why in the words of the server, and can try again', async () => {
    rows.Now = Array.from({ length: 45 }, () => need('Now'));
    const answer = new Subject<never>();
    wholeRead = () => answer;
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    executeAll()?.click();
    await settle();
    expect(executeAll()?.getAttribute('aria-busy')).toBe('true');
    answer.error(new HttpErrorResponse({ status: 503, error: { detail: 'الخدمة متوقفة الآن.' } }));
    await settle();
    expect(TestBed.inject(NeedPressRunner).request()).toBeNull();
    expect(executeAll()?.getAttribute('aria-busy')).toBeNull();
    const alert = (): HTMLElement | null => el().querySelector('[data-testid="needs-execute-failed"]');
    expect(text(alert())).toContain('الخدمة متوقفة الآن.');
    expect(group('Now')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(20);
    wholeRead = null;
    alert()?.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')?.click();
    await settle();
    expect(alert()).toBeNull();
    const request = TestBed.inject(NeedPressRunner).request();
    expect(request?.needs.length).toBe(45);
    request?.answer(null);
  });

  it('sends the first 200 of more, the most one press takes, and says so', async () => {
    rows.Now = Array.from({ length: 250 }, () => need('Now'));
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(text(executeAll())).toBe('تنفيذ أول 200 من 250 معًا');
    executeAll()?.click();
    await settle();
    const request = TestBed.inject(NeedPressRunner).request();
    expect(request?.needs.map((n) => n.id)).toEqual(rows.Now.slice(0, 200).map((n) => n.id));
    request?.answer(null);
  });

  it('opens nothing when the search changed or the page closed while it was reading', async () => {
    rows.Now = Array.from({ length: 45 }, () => need('Now'));
    const answer = (): Subject<never> => {
      const s = new Subject<never>();
      wholeRead = () => s;
      return s;
    };
    const all = (s: Subject<never>): void => {
      s.next(new HttpResponse({ body: rows.Now, headers: new HttpHeaders({ 'X-Total-Count': '45' }) }) as never);
    };
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    const first = answer();
    executeAll()?.click();
    await TestBed.inject(Router).navigate([], { queryParams: { q: 'محمود' } });
    await settle();
    all(first);
    await settle();
    expect(TestBed.inject(NeedPressRunner).request()).toBeNull();

    const second = answer();
    executeAll()?.click();
    fixture.destroy();
    all(second);
    await vi.advanceTimersByTimeAsync(300);
    expect(TestBed.inject(NeedPressRunner).request()).toBeNull();
  });

  it('has no first group and no button for who executes nothing', async () => {
    granted = (p) => p === 'Inventory.Beneficiaries.View';
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(group('Now')).toBeNull();
    expect(group('Step')).not.toBeNull();
    expect(el().querySelector('[data-testid="needs-execute-all"]')).toBeNull();
    expect(el().querySelector('[data-testid="needs-add"]')).toBeNull();
  });

  it('shows what is finished only when asked, and hides it again', async () => {
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    const toggle = (): HTMLButtonElement | null => el().querySelector('[data-testid="needs-done-toggle"]');
    expect(text(toggle())).toBe('عرض ما انتهى');
    toggle()?.click();
    await settle();
    expect(TestBed.inject(Router).url).toContain('done=1');
    expect(text(group('Done')?.querySelector('h2') ?? null)).toBe('ما انتهى');
    expect(text(toggle())).toBe('إخفاء ما انتهى');
    toggle()?.click();
    await settle();
    expect(group('Done')).toBeNull();
  });

  it('asks for twenty more rows of one group', async () => {
    rows.Other = Array.from({ length: 25 }, () => need('Other'));
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(group('Other')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(20);
    expect(text(group('Other'))).toContain('يظهر 20 من 25');
    el().querySelector<HTMLButtonElement>('[data-testid="needs-more-Other"]')?.click();
    await settle();
    expect(group('Other')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(25);
    expect(el().querySelector('[data-testid="needs-more-Other"]')).toBeNull();
  });

  it('shows the one loading look until the first answer', async () => {
    waiting = true;
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(el().querySelector('[data-testid="loading"]')).not.toBeNull();
    expect(el().querySelector('[data-testid^="needs-group-"]')).toBeNull();
  });

  it('says which group failed, and its retry reads again', async () => {
    broken = 'Step';
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(text(group('Step')?.querySelector('[role="alert"]') ?? null)).toContain('تعذّر تحميل الاحتياجات.');
    expect(group('Now')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(3);
    broken = null;
    group('Step')?.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')?.click();
    await settle();
    expect(group('Step')?.querySelector('[role="alert"]')).toBeNull();
    expect(group('Step')?.querySelectorAll('[data-testid^="need-row-"]').length).toBe(2);
  });

  it('keeps the search in the address, a moment after the last letter', async () => {
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    const search = el().querySelector<HTMLInputElement>('input[data-testid="needs-search"]')!;
    expect(search.getAttribute('aria-label')).toBe('بحث');
    expect(search.maxLength).toBe(100);
    search.value = 'محمود';
    search.dispatchEvent(new Event('input'));
    expect(TestBed.inject(Router).url).not.toContain('q=');
    await settle();
    await settle();
    expect(TestBed.inject(Router).parseUrl(TestBed.inject(Router).url).queryParams['q']).toBe('محمود');
  });

  it('says so when a group is empty', async () => {
    rows.Now = [];
    rows.Step = [];
    fixture = TestBed.createComponent(NeedsBoardPage);
    await settle();
    expect(text(group('Now'))).toContain('لا شيء جاهز للتنفيذ الآن.');
    expect(text(el().querySelector('[data-testid="needs-summary"]'))).toBe('لا شيء ينتظرك الآن.');
  });
});
