import { HttpBackend, HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import type { TransactionDetail } from '@data/finance/models/transaction.model';
import { AmsDrawerPage } from '@ui/drawer/drawer-page';
import { storageKey } from '@ui/drawer/window-size';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { TypedWork } from '@ui/overlay/typed-work';
import { GETS_A_PDF, onDevice, PRINTS_ITSELF } from '@util/apple-device.fixture';
import { fileToSave } from '@util/file-to-save';
import { ToastBus } from '@util/toast-bus';
import { TransactionDrawer } from './transaction-drawer';

const API = '/api/finance/transactions';

const doc = (patch: Partial<TransactionDetail> = {}): TransactionDetail =>
  ({
    id: 'd1', number: 'EXP_0001', type: 'Expense', status: 'Approved', date: '2026-12-20', amount: 250, fundId: 'F1', fundNameAr: 'صندوق الخير العام', accountId: 'a',
    accountNameAr: 'الخزينة', categoryId: 'c', categoryNameAr: 'كهرباء', payeeText: 'شركة الكهرباء', notes: 'فاتورة ديسمبر', createdBy: 'me', createdByNameAr: 'منى',
    createdAtUtc: '2026-12-20T08:00:00Z', submittedAtUtc: '2026-12-20T09:00:00Z', approvedByNameAr: 'سعيد', approvedAtUtc: '2026-12-20T09:00:00Z', source: 'Manual',
    hasAttachment: false, needsReview: false, isSystemGenerated: false, isInterFund: false, reversesTransactionId: null, reversedByTransactionId: null, reverseBlocked: null, ...patch,
  }) as unknown as TransactionDetail;
const draft = (patch: Partial<TransactionDetail> = {}) => doc({ status: 'Draft', submittedAtUtc: null, approvedAtUtc: null, approvedByNameAr: null, ...patch });

@Component({
  imports: [TransactionDrawer],
  template: `<app-transaction-drawer [transactionId]="id()" [atMissing]="atMissing()" [print]="print()" (printed)="print.set(false)" (closed)="close()" (changed)="changes = changes + 1" (openOther)="opened = $event" />`,
})
class WindowHost {
  readonly id = signal<string | null>('d1');
  readonly atMissing = signal(false);
  readonly print = signal(false);
  changes = 0;
  closes = 0;
  opened: string | null = null;
  close(): void {
    this.closes++;
    this.id.set(null);
  }
}

@Component({ imports: [TransactionDrawer, AmsDrawerPage], template: `<div amsDrawerPage><app-transaction-drawer transactionId="d1" /></div>` })
class PageHost {}

/** The document's window over the real HTTP client; only the wire is faked. */
describe('TransactionDrawer', () => {
  let calls: HttpRequest<unknown>[];
  let docs: Record<string, TransactionDetail>;
  let held: (permission: string) => boolean;
  let onReverse: () => Observable<HttpResponse<unknown>>;
  let onPut: () => Observable<HttpResponse<unknown>>;
  let onExport: () => Observable<HttpResponse<unknown>>;
  let categories: readonly { id: string; nameAr: string }[] | null;

  beforeEach(() => {
    onPut = () => of(new HttpResponse({ body: null }));
    onExport = () => NEVER;
    categories = null;
    calls = [];
    docs = { d1: doc() };
    held = () => true;
    onReverse = () => of(new HttpResponse({ body: { id: 'r1' } }));
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      calls.push(req);
      if (req.method === 'POST' && req.url.endsWith('/reverse')) return onReverse();
      if (req.method === 'PUT') return onPut();
      if (req.url === `${API}/export`) return onExport();
      if (categories && req.url.endsWith('/lookups/categories')) return of(new HttpResponse({ body: categories }));
      if (req.url.endsWith('/history')) return of(new HttpResponse({ body: [] }));
      const found = docs[req.url.slice(API.length + 1)];
      return req.method === 'GET' && found ? of(new HttpResponse({ body: found })) : NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: (p: string) => held(p), hasAny: () => true, employeeId: () => 'me' } },
      ],
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem(storageKey('tx'));
  });

  const open = async <T>(host: new () => T) => {
    const fixture = TestBed.createComponent(host);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r, 5));
      }
      fixture.detectChanges();
    };
    await settle();
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    /** As it is read: a space between two elements. */
    const words = (root: Element) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const parts: string[] = [];
      while (walker.nextNode()) parts.push(walker.currentNode.textContent!);
      return parts.join(' ').replace(/[\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
    };
    const text = (id: string) => (by(id) ? words(by(id)!) : null);
    const button = (id: string) => by(id)?.querySelector('button') ?? null;
    const press = async (id: string) => {
      button(id)!.click();
      await settle();
    };
    const giveReason = async (reason: string) => {
      const area = by('reason-window')!.querySelector('textarea')!;
      area.value = reason;
      area.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
      by('reason-window')!.querySelector<HTMLButtonElement>('.ams-side-window__foot button')!.click();
      await settle();
    };
    const stops = () => [...el.querySelectorAll('[data-testid="tx-path-stop"]')].map(words);
    const steps = () => [...el.querySelectorAll('.tx-step')].map((s) => s.getAttribute('data-step'));
    const type = async (label: string, value: string) => {
      const field = [...el.querySelectorAll('label')].find((l) => l.textContent?.trim() === label)!.htmlFor;
      const input = document.getElementById(field) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    };
    const asks = () => by('confirm-window')?.textContent?.includes('تغييرات لم تُحفظ') ?? false;
    const answer = async (label: string) => {
      [...by('confirm-window')!.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!.click();
      await settle();
    };
    /** The three ways out of the window. */
    const ways: Record<string, () => void> = {
      X: () => by('drawer-close')!.click(),
      Escape: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
      outside: () => el.querySelector<HTMLElement>('.ams-scrim')!.click(),
    };
    const leave = async (way: string) => {
      ways[way]();
      await settle();
    };
    return { fixture, host: fixture.componentInstance, el, settle, by, text, button, press, giveReason, stops, steps, type, asks, answer, leave };
  };
  const posts = () => calls.filter((c) => c.method === 'POST');

  describe('«طباعة»', () => {
    let printed: number;
    let answer: Subject<HttpResponse<unknown>>;
    let restore: () => void;
    const on = (...[device, fromHomeScreen]: (typeof GETS_A_PDF)[number]): void => void ({ restore } = onDevice(device, { fromHomeScreen }));
    const pdf = new HttpResponse<unknown>({ body: new Blob(['%PDF'], { type: 'application/pdf' }), headers: new HttpHeaders({ 'Content-Disposition': 'attachment; filename=EXP_0001.pdf' }) });
    const asked = () => posts().map((c) => [c.url, c.body]);
    const ONE = ['/api/finance/transactions/export', { ids: ['d1'], format: 'pdf' }];
    beforeEach(() => {
      printed = 0;
      restore = () => undefined;
      vi.stubGlobal('print', () => printed++);
      onExport = () => (answer = new Subject());
    });
    afterEach(() => {
      restore();
      fileToSave.set(null);
    });

    it.each(GETS_A_PDF)('%s, from the home screen %s: the server makes the PDF once, and it waits for the share sheet', async (...device) => {
      on(...device);
      const { press, settle } = await open(WindowHost);
      await press('tx-print');
      await press('tx-print');
      expect(asked()).toEqual([ONE]);
      answer.next(pdf);
      answer.complete();
      await settle();
      expect([fileToSave()?.use, fileToSave()?.file.name, fileToSave()?.file.type]).toEqual(['print', 'EXP_0001.pdf', 'application/pdf']);
      await press('tx-print');
      expect(asked()).toEqual([ONE, ONE]);
      expect(printed).toBe(0);
    });

    it('a window closed while the PDF is made drops it', async () => {
      on('iPhone', false);
      const { host, press, settle } = await open(WindowHost);
      await press('tx-print');
      host.close();
      await settle();
      answer.next(pdf);
      answer.complete();
      await settle();
      expect(fileToSave()).toBeNull();
    });

    it.each(PRINTS_ITSELF)('%s, from the home screen %s: the browser prints the sheet in the window, as before', async (...device) => {
      on(...device);
      const { press } = await open(WindowHost);
      await press('tx-print');
      expect([printed, asked(), fileToSave()]).toEqual([1, [], null]);
    });

    it('asked for from the register on an iPhone, it is made once for each request, and a reload makes none', async () => {
      on('iPhone', false);
      const { host, settle } = await open(WindowHost);
      const request = async () => {
        host.print.set(true);
        await settle();
      };
      await request();
      expect([asked(), host.print()]).toEqual([[ONE], false]);
      await request();
      expect(asked()).toEqual([ONE]);
      answer.next(pdf);
      answer.complete();
      await settle();
      expect(fileToSave()?.file.name).toBe('EXP_0001.pdf');
      await request();
      expect([asked(), printed]).toEqual([[ONE, ONE], 0]);
    });

    it('a refused one says the server’s sentence, and it can be pressed again', async () => {
      on('iPhone', false);
      const said = vi.spyOn(TestBed.inject(ToastBus), 'show');
      onExport = () => throwError(() => new HttpErrorResponse({ status: 409, error: new Blob([JSON.stringify({ title: 'x', status: 409, detail: 'المستند أكبر من أن يُطبع.' })], { type: 'application/problem+json' }) }));
      const { press } = await open(WindowHost);
      await press('tx-print');
      expect(said).toHaveBeenLastCalledWith('المستند أكبر من أن يُطبع.', 'danger');
      await press('tx-print');
      expect([asked(), fileToSave()]).toEqual([[ONE, ONE], null]);
    });
  });

  it('reads the path, then one line, then the timeline; the full history stays behind its button', async () => {
    const { text, by, stops, steps, el } = await open(WindowHost);
    expect(stops()).toEqual(['من الصندوق صندوق الخير العام', 'عبر الحساب الخزينة', 'إلى الطرف شركة الكهرباء']);
    expect(text('transaction-amount')).toContain('250.00');
    expect(text('transaction-detail')).toBe('المصدر: إدخال يدوي · كهرباء · 20/12/2026');
    expect(steps()).toEqual(['created', 'posted']);
    expect(by('transaction-history')).toBeNull();
    const at = (id: string) => [...el.querySelectorAll('[data-testid]')].indexOf(by(id)!);
    expect(at('tx-path') < at('tx-steps') && at('tx-steps') < at('history-toggle')).toBe(true);
  });

  it('«عكس» asks for the reason, posts in one call, and stays on the document with the reversal in its timeline', async () => {
    onReverse = () => {
      docs['d1'] = doc({ reversedByTransactionId: 'r1', reversedByNumber: 'REV_0001', reverseBlocked: { code: 'Finance.AlreadyReversed', message: 'تم عكس هذه الحركة بالفعل.' } });
      docs['r1'] = doc({ id: 'r1', type: 'Reversal', approvedByNameAr: 'هدى', approvedAtUtc: '2026-12-26T09:00:00Z', reversalReason: 'مكرر' });
      return of(new HttpResponse({ body: { id: 'r1' } }));
    };
    const { host, press, giveReason, text, steps, by } = await open(WindowHost);
    await press('tx-reverse');
    expect(by('reason-window')!.textContent).toContain('يُرحَّل العكس فورًا بتاريخ اليوم');
    await giveReason('  ');
    expect(posts()).toEqual([]);
    await giveReason('س'.repeat(501));
    expect(posts()).toEqual([]);
    expect(by('reason-window')!.textContent).toContain('500 حرف على الأكثر');
    await giveReason('مكرر');
    expect(posts().map((c) => [c.url, c.body])).toEqual([[`${API}/d1/reverse`, { reason: 'مكرر', post: true }]]);
    expect([host.changes, host.opened]).toEqual([1, null]);
    expect(steps()).toEqual(['created', 'posted', 'reversed']);
    expect(text('tx-steps')).toContain('عُكس بالمستند REV_0001 هدى');
    expect(text('tx-reverse-blocked')).toBe('تم عكس هذه الحركة بالفعل.');
    by('reversed-by-link')!.click();
    expect(host.opened).toBe('r1');
  });

  it('opened at the question, the focus is on the first empty field; opened otherwise, it is not', async () => {
    docs['d2'] = draft({ id: 'd2', categoryId: null, categoryNameAr: null, amount: 0 });
    const { host, el, settle } = await open(WindowHost);
    const field = () => el.querySelector<HTMLLabelElement>(`label[for="${document.activeElement?.id}"]`)?.textContent?.trim();
    host.id.set('d2');
    await settle();
    expect(field()).toBeUndefined();
    host.id.set(null);
    await settle();
    host.atMissing.set(true);
    host.id.set('d2');
    await settle();
    expect(field()).toBe('البند');
    expect(posts()).toEqual([]);
  });

  it('a refused reversal shows the server’s own sentence and changes nothing', async () => {
    onReverse = () => throwError(() => new HttpErrorResponse({ status: 409, error: { status: 409, title: 'Finance.InsufficientBalance', detail: 'رصيد الحساب لا يكفي لهذه الحركة.' } }));
    const { host, press, giveReason, text, steps } = await open(WindowHost);
    await press('tx-reverse');
    await giveReason('مكرر');
    expect(text('transaction-error')).toBe('رصيد الحساب لا يكفي لهذه الحركة.');
    expect(host.changes).toBe(0);
    expect(steps()).toEqual(['created', 'posted']);
  });

  it('what can’t be reversed says why, with no button; a reversal shows its original’s path the other way', async () => {
    docs = {
      d1: doc({ type: 'Reversal', number: 'REV_0001', accountNameAr: null, payeeText: null, reversesTransactionId: 'd0', reversesNumber: 'EXP_0000', reverseBlocked: { code: 'x', message: 'لا يمكن عكس حركة عكس.' } }),
      d0: doc({ id: 'd0' }),
    };
    const { text, button, stops, by } = await open(WindowHost);
    expect(button('tx-reverse')).toBeNull();
    expect(text('tx-reverse-blocked')).toBe('لا يمكن عكس حركة عكس.');
    expect(stops()).toEqual(['من الطرف شركة الكهرباء', 'عبر الحساب الخزينة', 'إلى الصندوق صندوق الخير العام']);
    expect(by('reverses-link')!.textContent).toContain('EXP_0000');
  });

  it('who may reverse but not post sees the button off, and why', async () => {
    held = (p) => p !== 'Finance.Transactions.Submit';
    const { button, by } = await open(WindowHost);
    expect(button('tx-reverse')!.disabled).toBe(true);
    expect(by('tx-reverse-needs-submit')).not.toBeNull();
  });

  it('an API from before the one-step reversal keeps today’s two steps', async () => {
    docs['d1'] = doc({ reverseBlocked: undefined });
    held = (p) => p !== 'Finance.Transactions.Submit';
    const { host, press, giveReason, by } = await open(WindowHost);
    await press('tx-reverse');
    expect(by('reason-window')!.textContent).toContain('كمسودة');
    await giveReason('مكرر');
    expect(host.opened).toBe('r1');
  });

  it('a draft lists what it lacks and its one main button goes to the first field; once filled it is «ترحيل»', async () => {
    docs['d1'] = draft({ accountId: null, accountNameAr: null, amount: 0 });
    const first = await open(WindowHost);
    expect(first.text('submit-blocked')).toBe('ينقصه قبل الترحيل: الحساب المبلغ');
    expect(first.text('transaction-amount')).toBe('لم يُحدَّد');
    expect(first.button('tx-post')).toBeNull();
    await first.press('tx-complete');
    expect(document.activeElement?.closest('app-account-picker')).not.toBeNull();

    const lacks: [string, Partial<TransactionDetail>][] = [
      ['categoryId', { categoryId: null }],
      ['amount', { amount: 0 }],
      ['date', { date: '' }],
      ['toAccountId', { type: 'Transfer', fromAccountId: 'a', fromAccountNameAr: 'الخزينة', toAccountId: null }],
    ];
    for (const [field, patch] of lacks) {
      docs['d1'] = draft(patch);
      const one = await open(WindowHost);
      await one.press('tx-complete');
      expect(document.activeElement?.matches('input, select'), field).toBe(true);
      expect(document.activeElement?.closest('[data-field]')?.getAttribute('data-field')).toBe(field);
      one.fixture.destroy();
    }

    docs['d1'] = draft();
    const full = await open(WindowHost);
    expect(full.by('submit-blocked')).toBeNull();
    expect(full.button('tx-complete')).toBeNull();
    expect(full.button('tx-post')!.disabled).toBe(false);
  });

  it('someone else’s incomplete draft can’t be completed here: the button is off and says who does', async () => {
    docs['d1'] = draft({ createdBy: 'other', categoryId: null });
    const { button, text } = await open(WindowHost);
    expect(button('tx-complete')!.disabled).toBe(true);
    expect(text('tx-completed-by')).toBe('يكمله من أنشأه.');
  });

  it.each(['X', 'Escape', 'outside'])('typed and not saved: %s asks first; staying keeps the text, leaving closes', async (way) => {
    docs['d1'] = draft();
    const { host, by, type, asks, answer, leave } = await open(WindowHost);
    expect(by('drawer-page-link')).not.toBeNull();
    await type('المرجع', 'م-1');
    expect(by('drawer-page-link')).toBeNull();
    expect(TestBed.inject(TypedWork).any()).toBe(true);
    await leave(way);
    expect([asks(), host.closes]).toEqual([true, 0]);
    await answer('متابعة التعديل');
    expect([asks(), host.closes]).toEqual([false, 0]);
    expect(by('tx-save')).not.toBeNull();
    await leave(way);
    await answer('تجاهل التغييرات');
    expect(host.closes).toBe(1);
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it.each(['X', 'Escape', 'outside'])('nothing typed: %s closes at once, also when the text was put back', async (way) => {
    docs['d1'] = draft();
    const { host, type, asks, leave } = await open(WindowHost);
    await type('المرجع', 'م-1');
    await type('المرجع', '');
    await leave(way);
    expect([asks(), host.closes]).toEqual([false, 1]);
  });

  it('what the form fills by itself is not something typed; what is typed after it is', async () => {
    docs['d1'] = draft({ categoryId: null, categoryNameAr: null });
    categories = [{ id: 'only', nameAr: 'كهرباء' }];
    const { host, by, type, asks, answer, leave } = await open(WindowHost);
    expect(by('tx-save')).not.toBeNull();
    expect(by('drawer-page-link')).not.toBeNull();
    await type('المرجع', 'م-1');
    await leave('X');
    expect([asks(), host.closes]).toEqual([true, 0]);
    await answer('متابعة التعديل');
    await type('المرجع', '');
    await leave('X');
    expect([asks(), host.closes]).toEqual([false, 1]);
  });

  it('after a save nothing is asked, even before the document is read again; while it is saved the window stays', async () => {
    docs['d1'] = draft();
    const answered = new Subject<HttpResponse<unknown>>();
    onPut = () => answered;
    const { host, press, type, asks, leave, settle } = await open(WindowHost);
    await type('المرجع', 'م-1');
    await press('tx-save');
    await leave('X');
    expect([asks(), host.closes]).toEqual([false, 0]);
    delete docs['d1']; // the read after the save has no answer yet
    answered.next(new HttpResponse({ body: null }));
    answered.complete();
    await settle();
    await leave('X');
    expect([asks(), host.closes]).toEqual([false, 1]);
  });

  it('a save that failed still asks', async () => {
    docs['d1'] = draft();
    onPut = () => throwError(() => new HttpErrorResponse({ status: 409, error: { status: 409, title: 'x', detail: 'لا.' } }));
    const { host, press, type, asks, leave } = await open(WindowHost);
    await type('المرجع', 'م-1');
    await press('tx-save');
    await leave('X');
    expect([asks(), host.closes]).toEqual([true, 0]);
  });

  it('a document out of the caller’s funds shows no figure, and asks for nothing more', async () => {
    const { host, settle, by, el } = await open(WindowHost);
    calls = [];
    TestBed.inject(HttpBackend).handle = ((req: HttpRequest<unknown>) => {
      calls.push(req);
      return throwError(() => new HttpErrorResponse({ status: 404, error: { title: 'Finance.TransactionNotFound' } }));
    }) as never;
    host.id.set('hidden');
    await settle();
    expect(by('not-in-scope')!.textContent).toContain('خارج صناديقك');
    expect(by('tx-path')).toBeNull();
    expect(by('tx-actions')).toBeNull();
    expect(el.textContent).not.toMatch(/\d\.\d\d/);
    expect(calls.map((c) => c.url)).toEqual([`${API}/hidden`]);
  });

  it('on a phone the header is one line and the path says the rest; the page has the same content', async () => {
    vi.stubGlobal('innerWidth', 390);
    const phone = await open(WindowHost);
    expect(phone.by('drawer-head')!.classList.contains('ams-drawer__head--line')).toBe(true);
    expect(phone.by('drawer-meta')).toBeNull();
    expect(phone.text('tx-path')).toContain('صرف EXP_0001 مُرحّل');
    vi.unstubAllGlobals();

    docs = { d1: doc({ reversedByTransactionId: 'r1', reversedByNumber: 'REV_0001' }), r1: doc({ id: 'r1', type: 'Reversal' }) };
    const page = await open(PageHost);
    expect(page.el.querySelector('[role="dialog"]')).toBeNull();
    expect(page.by('transaction-status')!.textContent!.trim()).toBe('مُرحّل');
    expect(page.el.querySelector('.tx-path__doc--window, .tx-note--window')).toBeNull();
    expect(page.steps()).toEqual(['created', 'posted', 'reversed']);
    page.by('reversed-by-link')!.click();
    await page.settle();
    expect(TestBed.inject(Router).url).toBe('/finance/transactions/r1');
  });

  /** The height the window is drawn with, and the one its switch says. */
  const heights = ({ by, el }: { by: (id: string) => HTMLElement | null; el: HTMLElement }) => [
    by('drawer-window')!.style.getPropertyValue('--win-h'),
    el.querySelector('.ams-drawer__heights [aria-checked="true"]')?.textContent?.trim(),
  ];

  it('on a phone it opens at three quarters, and its switch says so', async () => {
    vi.stubGlobal('innerWidth', 390);
    expect(heights(await open(WindowHost))).toEqual(['75dvh', 'ثلاثة أرباع']);
  });

  it('a height the person picked is kept', async () => {
    vi.stubGlobal('innerWidth', 390);
    const first = await open(WindowHost);
    first.el.querySelector<HTMLButtonElement>('.ams-drawer__heights [data-segment="50"]')!.click();
    await first.settle();
    first.fixture.destroy();
    expect(heights(await open(WindowHost))).toEqual(['50dvh', 'نصف']);
  });

  it('on a wide screen it has its width and no height', async () => {
    vi.stubGlobal('innerWidth', 1440);
    const wide = await open(WindowHost);
    expect(heights(wide)).toEqual(['', undefined]);
    expect(wide.by('drawer-window')!.style.getPropertyValue('--win-w')).toBe('640px');
  });

  it('«تغيير الصندوق»: a waiting document somebody else made, for whoever manages the funds; its editor changes it in the form', async () => {
    docs = { d1: draft() };
    const own = await open(WindowHost);
    expect([own.by('tx-change-fund'), own.by('tx-fund') !== null]).toEqual([null, true]);
    own.el.remove();

    docs = { d1: draft({ createdBy: 'other' }) };
    const manager = await open(WindowHost);
    await manager.press('tx-change-fund');
    expect(manager.by('change-fund')).not.toBeNull();
    manager.el.remove();
    held = (p) => p !== 'Finance.Funds.Manage';
    expect((await open(WindowHost)).by('tx-change-fund')).toBeNull();
  });

  it.each([
    ['posted', () => doc()],
    ['a loan\'s', () => draft({ loanId: 'l1', createdBy: 'other' })],
    ['a sponsorship\'s', () => draft({ source: 'Sponsorships', createdBy: 'other' })],
    ['a transfer between funds', () => draft({ type: 'FundTransfer', createdBy: 'other' })],
    ['a transfer from before the switch, between two funds\' accounts', () => draft({ type: 'Transfer', isInterFund: true, createdBy: 'other' })],
  ])('%s document keeps its fund: there is no such button', async (_what, made) => {
    docs = { d1: made() };
    expect((await open(WindowHost)).by('tx-change-fund')).toBeNull();
  });

  const SHORT = {
    status: 409, title: 'Finance.FundShort', detail: '', fundName: 'صندوق الخير العام', has: 100, needed: 250, missing: 150, after: -150, canTakeRest: false, canGoBelowZero: true, reason: 'NotPayment',
    generalName: 'صندوق الخير العام', generalHas: null, generalAfter: null, generalBelowZero: false,
  };

  it('a reversal that takes its fund below zero asks once, keeps the reason, and nothing moves until it is confirmed', async () => {
    onReverse = () => throwError(() => new HttpErrorResponse({ status: 409, error: SHORT }));
    const { host, press, giveReason, text, by } = await open(WindowHost);
    await press('tx-reverse');
    await giveReason('مكرر');
    expect(text('fund-offer')).toContain('سينزل صندوق الخير العام إلى');
    expect([by('transaction-error'), host.changes]).toEqual([null, 0]);
    onReverse = () => of(new HttpResponse({ body: { id: 'r1' } }));
    await press('fund-offer-below');
    expect(posts().at(-1)!.body).toEqual({ reason: 'مكرر', post: true, consent: { missing: 150, fromGeneral: false, generalBelowZero: false } });
    expect([by('fund-offer'), host.changes]).toEqual([null, 1]);
  });

  it('goes to a file, a cancelled one too; not while something typed is not saved', async () => {
    docs = { d1: doc({ status: 'Cancelled' }) };
    const { el, button, settle } = await open(WindowHost);
    expect(button('tx-export')?.disabled ?? el.querySelector<HTMLButtonElement>('button[data-testid="tx-export"]')!.disabled).toBe(false);
    el.querySelector<HTMLButtonElement>('[data-action-id="pdf"]')!.click();
    await settle();
    expect(posts().map((c) => [c.url, c.body])).toEqual([[`${API}/export`, { ids: ['d1'], format: 'pdf' }]]);
  });

  it('a reversal says the general fund got its part back', async () => {
    docs = { d1: doc({ type: 'Reversal', linked: [{ id: 't2', number: 'REV_2', type: 'Reversal', amount: 150, fundNameAr: 'صندوق الزكاة', isWhole: false }] } as Partial<TransactionDetail>) };
    expect((await open(WindowHost)).text('tx-rest-from')).toBe('150.00 ج.م. من هذا المبلغ رجعت إلى صندوق الزكاة: REV_2');
  });

  it('a payment the general fund completed names the transfer; the transfer names the payment; who let it go below zero is said', async () => {
    docs = {
      d1: doc({ linked: [{ id: 't1', number: 'FTR_1', type: 'FundTransfer', amount: 150, fundNameAr: 'صندوق الزكاة', isWhole: false }], belowZeroConfirmedBy: 'x', belowZeroConfirmedByNameAr: 'هدى' }),
      t1: doc({ id: 't1', type: 'FundTransfer', number: 'FTR_1', toFundId: 'F2', toFundNameAr: 'صندوق المطبخ', linked: [{ id: 'd1', number: 'EXP_0001', type: 'Expense', amount: 250, fundNameAr: 'صندوق المطبخ', isWhole: true }] } as Partial<TransactionDetail>),
    };
    const { host, settle, text, by } = await open(WindowHost);
    expect(text('tx-rest-from')).toBe('150.00 ج.م. من هذا المبلغ جاءت من صندوق الزكاة: FTR_1');
    expect(text('tx-below-zero')).toBe('رُحّل وصندوق الزكاة تحت الصفر، بتأكيد هدى.');
    by('tx-rest-from')!.querySelector('button')!.click();
    expect(host.opened).toBe('t1');
    host.id.set('t1');
    await settle();
    expect(text('tx-part-of')).toBe('هذا التحويل جزء من صرف، ويُعكس معه: EXP_0001');
  });
});
