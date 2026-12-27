import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, delay, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { TransactionCreateDrawer } from './transaction-create-drawer';
import type { EditableTransactionType } from './transaction-form';

const API = '/api/finance/transactions';
const account = (id: string, nameAr: string, isMain = false) => ({ id, number: id, nameAr, type: 'Cash', balance: 500, isMain });
const KITCHEN = account('k', 'خزينة المطبخ');
const MAIN = account('g', 'الخزينة الرئيسية', true);
const FUNDS = [['General', 'صندوق الخير العام'], ['Kitchen', 'صندوق المطبخ']].map(([id, nameAr]) => ({ id, code: id, nameAr, kind: id, isActive: true }));

@Component({
  imports: [TransactionCreateDrawer],
  template: `<app-transaction-create-drawer [type]="type()" [settlesEntryId]="settles()" (closed)="close()" (changed)="changes = changes + 1" />`,
})
class Host {
  readonly type = signal<EditableTransactionType | null>(null);
  readonly settles = signal<string | null>(null);
  changes = 0;
  closes = 0;
  close(): void {
    this.closes += 1;
    this.type.set(null);
  }
}

type Step = 'create' | 'save' | 'file' | 'submit';

/** The window over the real HTTP client; only the wire is faked. */
describe('TransactionCreateDrawer', () => {
  let calls: HttpRequest<unknown>[];
  let consents: unknown[];
  let accounts: readonly ReturnType<typeof account>[];
  let held: (permission: string) => boolean;
  /** Each fails its next call, once. */
  let fails: Partial<Record<Step, { status: number; error: unknown }>>;
  let doc: Record<string, unknown>;
  const refuse = (step: Step, title: string, detail = '') => (fails[step] = { status: 409, error: { status: 409, title, detail, errors: { [title]: [detail] } } });

  beforeEach(() => {
    localStorage.clear();
    calls = [];
    consents = [];
    // The kitchen's first, so the order on screen is the window's own.
    accounts = [KITCHEN, MAIN];
    held = () => true;
    fails = {};
    doc = { id: 'd1', number: 'EXP_0001', type: 'Expense', status: 'Draft', amount: 40, date: '2026-12-26', hasAttachment: false, fundNameAr: 'صندوق الخير العام', categoryId: 'forced', payeeText: 'مورد المستحق' };
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const ok = (body: unknown) => of(new HttpResponse<unknown>({ body })).pipe(delay(1));
    const act = (step: Step, patch: Record<string, unknown> = {}): Observable<HttpResponse<unknown>> => {
      const failure = fails[step];
      delete fails[step];
      if (failure) return throwError(() => new HttpErrorResponse(failure));
      doc = { ...doc, ...patch };
      return ok(step === 'create' ? { id: 'd1' } : null);
    };
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      calls.push(req);
      if (req.method === 'POST' && req.url.endsWith('/submit')) consents.push((req.body as { consent?: unknown } | null)?.consent ?? null);
      switch (`${req.method} ${req.url}`) {
        case 'GET /api/finance/lookups/accounts':
          return ok(accounts);
        case 'GET /api/finance/funds':
          return ok(FUNDS);
        case 'GET /api/finance/lookups/categories':
          return ok(['c', 'other'].map((id) => ({ id, code: id, nameAr: `بند ${id}`, direction: 'Expense', appliesTo: 'AnyFund', parentId: null })));
        case 'GET /api/finance/accounts':
          return ok(accounts);
        case 'GET /api/finance/entries/e1':
          return ok({ id: 'e1', number: 'ENT_1', openAmount: 40, partyName: 'مورد المستحق', fundId: 'General', fundNameAr: 'صندوق الخير العام' });
        case 'POST /api/finance/incomes':
        case 'POST /api/finance/expenses':
        case 'POST /api/finance/transfers':
        case 'POST /api/finance/fund-transfers':
          return act('create');
        case `PUT ${API}/d1/attachment`:
          return act('file', { hasAttachment: true });
        case `PUT ${API}/d1`:
          return act('save');
        case `POST ${API}/d1/submit`:
          return act('submit', { status: 'Approved' });
        case `GET ${API}/d1`:
          return ok(doc);
        case `GET ${API}/d1/history`:
          return ok([]);
        default:
          return NEVER;
      }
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
  afterEach(() => document.body.replaceChildren());

  async function open(type: EditableTransactionType, settles: string | null = null) {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 6; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r, 4));
      }
      fixture.detectChanges();
    };
    const show = async (next: EditableTransactionType, entry: string | null = null) => {
      host.settles.set(entry);
      host.type.set(next);
      await settle();
    };
    await settle();
    await show(type, settles);
    const by = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const text = (id: string) => by(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const button = (id: string) => by(id)?.querySelector('button') ?? null;
    const press = async (id: string) => {
      button(id)!.click();
      await settle();
    };
    const field = (label: string) => document.getElementById([...el.querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!.htmlFor) as HTMLInputElement;
    const fill = async (label: string, value: string) => {
      const input = field(label);
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      await settle();
    };
    const options = async (label: string) => {
      field(label).dispatchEvent(new Event('focus'));
      await settle();
      return [...el.querySelectorAll<HTMLElement>('[role="option"]')];
    };
    const names = async (label: string) => (await options(label)).map((o) => o.textContent!.trim().split(' (')[0]);
    const pick = async (label: string, name: string) => {
      const option = (await options(label)).find((o) => o.textContent!.includes(name))!;
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await settle();
    };
    const attach = async () => {
      const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'a.pdf')], configurable: true });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    const expense = async () => {
      await fill('المبلغ', '40');
      await pick('الحساب', MAIN.nameAr);
      await fill('الصندوق', 'General');
      await fill('البند', 'c');
    };
    const windows = () => el.querySelectorAll('[data-testid="drawer-window"]').length;
    return { host, el, settle, show, by, text, button, press, field, fill, names, pick, attach, expense, windows };
  }
  const writes = () => calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url.replace('/api/finance/', '')}`);
  const sent = (method: string, end: string) => calls.find((c) => c.method === method && c.url.endsWith(end))!.body;
  const [MAKE, UPLOAD, SAVE, POST] = ['POST expenses', 'PUT transactions/d1/attachment', 'PUT transactions/d1', 'POST transactions/d1/submit'];

  it('«ترحيل» makes, uploads and posts in one press, then the document stands in the same place', async () => {
    const w = await open('Expense');
    await w.expense();
    await w.attach();
    w.button('quick-second')!.click();
    w.button('quick-second')!.click(); // a double click
    await w.settle();
    expect(writes()).toEqual([MAKE, UPLOAD, POST]);
    expect([w.by('transaction-form'), w.by('tx-path') !== null, w.windows()]).toEqual([null, true, 1]);
    expect([w.host.changes, w.host.closes]).toEqual([1, 0]);
    w.by('drawer-close')!.click();
    await w.settle();
    expect([w.host.closes, w.windows()]).toEqual([1, 0]);
  });

  it('every control is off while a press runs', async () => {
    const w = await open('Expense');
    await w.expense();
    w.button('quick-second')!.click();
    TestBed.tick();
    expect(w.el.querySelector('fieldset')!.disabled).toBe(true);
    expect(['quick-second', 'dialog-save', 'dialog-cancel'].map((id) => w.button(id)!.disabled)).toEqual([true, true, true]);
    await w.settle();
  });

  it.each(['Income', 'Expense'] as const)('«%s» starts with neither an account nor a fund, and an account never brings one', async (type) => {
    const w = await open(type);
    expect([w.field('الحساب').value, w.field('الصندوق').value]).toEqual(['', '']);
    expect(await w.names('الحساب')).toEqual([KITCHEN.nameAr, MAIN.nameAr]);
    await w.pick('الحساب', KITCHEN.nameAr);
    expect(w.field('الصندوق').value).toBe('');
  });

  it('a failed upload keeps everything, posts nothing and says so; the next press goes on from there', async () => {
    const w = await open('Expense');
    await w.expense();
    await w.attach();
    refuse('file', 'Finance.AttachmentContentMismatch', 'محتوى الملف لا يطابق امتداده.');
    await w.press('quick-second');
    expect(writes()).toEqual([MAKE, UPLOAD]);
    expect(w.text('transaction-create-error')).toContain('محتوى الملف لا يطابق امتداده.');
    expect(w.text('transaction-create-draft')).toContain('المسودة EXP_0001 محفوظة بلا الملف');
    expect(document.activeElement).toBe(w.by('transaction-create-error'));
    expect([w.field('المبلغ').value, w.text('tx-new-file')!.includes('a.pdf')]).toEqual(['40', true]);
    await w.press('quick-second');
    expect(writes()).toEqual([MAKE, UPLOAD, UPLOAD, POST]);
    expect(w.by('tx-path')).not.toBeNull();
  });

  it('a refused posting keeps the draft and says why; only what changed is saved by the next press', async () => {
    const w = await open('Expense');
    await w.expense();
    refuse('submit', 'Finance.InsufficientBalance');
    await w.press('quick-second');
    const said = w.text('transaction-create-error')!;
    expect(['لم يُرحَّل المستند، ولم يتحرك مال.', 'رصيد الحساب لا يكفي', '500.00', 'المسودة EXP_0001 محفوظة'].filter((s) => !said.includes(s))).toEqual([]);
    await w.fill('المبلغ', '30');
    await w.press('dialog-cancel');
    expect(w.text('dialog-discard')).toContain('المسودة EXP_0001 محفوظة وتبقى في «الحركات»');
    await w.press('quick-second');
    expect(writes()).toEqual([MAKE, POST, SAVE, POST]);
    expect(sent('PUT', '/d1')).toMatchObject({ amount: 30, accountId: 'g', categoryId: 'c', fundId: 'General' });
  });

  it('a clean window closes at once; typed values, or a file alone, ask first', async () => {
    const w = await open('Transfer');
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(1);
    for (const change of [() => w.fill('المبلغ', '5'), () => w.attach()]) {
      await w.show('Income');
      await change();
      await w.press('dialog-cancel');
      expect([w.text('dialog-discard')!.includes('تجاهل التغييرات؟'), w.host.type()]).toEqual([true, 'Income']);
      w.host.type.set(null);
      await w.settle();
    }
  });

  it('what is missing is named before anything is sent, and the focus goes to it', async () => {
    const w = await open('Expense');
    await w.press('quick-second');
    expect(w.text('transaction-create-error')).toBe('ينقصه قبل الترحيل: الحساب، البند، الصندوق، المبلغ.');
    expect(document.activeElement).toBe(w.field('الحساب'));
    expect(writes()).toEqual([]);
  });

  it('«حفظ كمسودة» needs the date alone', async () => {
    const w = await open('Expense');
    await w.press('dialog-save');
    expect(writes()).toEqual([MAKE]);
    expect(sent('POST', '/expenses')).toMatchObject({ amount: 0, accountId: null, categoryId: null });
    expect(w.host.closes).toBe(1);

    await w.show('Transfer');
    await w.press('dialog-save');
    expect(sent('POST', '/transfers')).toMatchObject({ amount: 0, fromAccountId: null, toAccountId: null });

    calls = [];
    await w.show('Income');
    await w.fill('التاريخ', '');
    await w.press('dialog-save');
    expect(w.text('transaction-create-error')).toBe('ينقصه قبل الحفظ: التاريخ.');
    expect(writes()).toEqual([]);
  });

  it('without the permission to post, «حفظ كمسودة» is the one main button, and it closes the window', async () => {
    held = (p) => p !== 'Finance.Transactions.Submit';
    const w = await open('Expense');
    expect([w.button('quick-second'), w.button('dialog-save')!.classList.contains('ams-btn--primary')]).toEqual([null, true]);
    await w.expense();
    await w.press('dialog-save');
    expect(writes()).toEqual([MAKE]);
    expect([w.host.changes, w.host.closes, w.windows()]).toEqual([1, 1, 0]);
  });

  it('a transfer between accounts keeps one fund', async () => {
    const w = await open('Transfer');
    await w.pick('من حساب', MAIN.nameAr);
    await w.pick('إلى حساب', KITCHEN.nameAr);
    await w.fill('الصندوق', 'General');
    await w.fill('المبلغ', '40');
    await w.press('quick-second');
    expect(sent('POST', '/transfers')).toMatchObject({ fromAccountId: 'g', toAccountId: 'k', fundId: 'General', amount: 40 });
  });

  it('from a transfer to «تحويل بين الصناديق»: one account, two funds that differ, and nothing is saved without them', async () => {
    const w = await open('Transfer');
    await w.fill('المبلغ', '40');
    w.by('tx-between-funds')!.querySelector('button')!.click();
    await w.settle();
    expect(w.el.querySelector('h2')!.textContent!.trim()).toBe('تحويل بين الصناديق');
    await w.press('dialog-save');
    expect(w.text('transaction-create-error')).toBe('ينقصه قبل الحفظ: من صندوق، إلى صندوق.');
    await w.fill('من صندوق', 'General');
    expect([...w.field('إلى صندوق').querySelectorAll<HTMLOptionElement>('option')].map((o) => o.value)).not.toContain('General');
    await w.fill('إلى صندوق', 'Kitchen');
    await w.pick('المال موجود في', MAIN.nameAr);
    await w.press('quick-second');
    expect(sent('POST', '/fund-transfers')).toMatchObject({ fundId: 'General', toFundId: 'Kitchen', accountId: 'g', amount: 40 });
  });

  const short = (missing: number) => {
    fails.submit = {
      status: 409,
      error: {
        status: 409, title: 'Finance.FundShort', detail: '', fundName: 'صندوق المطبخ', has: 40 - missing, needed: 40, missing, after: -missing, canTakeRest: true, canGoBelowZero: false, reason: null,
        generalName: 'صندوق الخير العام', generalHas: 900, generalAfter: 900 - missing, generalBelowZero: false,
      },
    };
  };

  it('a short fund: the rest is offered here, and asked again when more is missing by then', async () => {
    const w = await open('Expense');
    await w.expense();
    short(15);
    await w.press('quick-second');
    expect([w.by('fund-offer') !== null, w.by('transaction-create-error')]).toEqual([true, null]);
    short(20);
    await w.press('fund-offer-take');
    expect(w.text('fund-offer-figures')).toContain('20.00');
    await w.press('fund-offer-take');
    expect(consents).toEqual([null, { missing: 15, fromGeneral: true, generalBelowZero: false }, { missing: 20, fromGeneral: true, generalBelowZero: false }]);
    expect(writes()).toEqual([MAKE, POST, POST, POST]);
    expect(w.by('tx-path')).not.toBeNull();
  });

  it('«ليس الآن» closes the window and the draft stays; another amount drops the offer', async () => {
    const w = await open('Expense');
    await w.expense();
    short(15);
    await w.press('quick-second');
    await w.fill('المبلغ', '30');
    expect(w.by('fund-offer')).toBeNull();
    short(5);
    await w.press('quick-second');
    await w.press('fund-offer-decline');
    expect([w.host.closes, w.host.changes > 0, w.windows()]).toEqual([1, true, 0]);
    expect(writes()).toEqual([MAKE, POST, SAVE, POST]);
  });

  it('the party is one of three: choosing another kind drops the one before it', async () => {
    const w = await open('Expense');
    await w.expense();
    const kind = async (value: string) => {
      w.el.querySelector<HTMLButtonElement>(`[data-segment="${value}"]`)!.click();
      await w.settle();
    };
    await kind('text');
    await w.fill('الاسم', 'شركة الكهرباء');
    await kind('family');
    expect(w.field('الأسرة').value).toBe('');
    await kind('text');
    expect(w.field('الاسم').value).toBe('');
    await w.fill('الاسم', 'شركة المياه');
    await w.press('dialog-save');
    expect(sent('POST', '/expenses')).toMatchObject({ payeeText: 'شركة المياه', payeeSupplierId: null, payeeFamilyId: null });
  });

  it('settles mode: the entry’s fund, party and category are forced, on a later edit of the draft too', async () => {
    const w = await open('Expense', 'e1');
    expect(w.text('settles-banner')).toContain('يسدد: ENT_1');
    expect([w.by('tx-party'), w.field('المبلغ').value, w.text('tx-fund-name')]).toEqual([null, '40', 'صندوق الخير العام']);
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(1); // what the entry filled is not typed

    await w.show('Expense', 'e1');
    await w.pick('الحساب', MAIN.nameAr);
    refuse('submit', 'Entry.OverSettled');
    await w.press('quick-second');
    await w.fill('المبلغ', '30');
    await w.press('quick-second');
    expect(sent('POST', '/expenses')).toMatchObject({ settlesEntryId: 'e1', payeeText: null, fundId: null });
    expect(sent('PUT', '/d1')).toMatchObject({ amount: 30, categoryId: 'forced', payeeText: 'مورد المستحق', fundId: null });
  });
});
