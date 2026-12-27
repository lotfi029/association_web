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
const account = (id: string, nameAr: string, fund: 'General' | 'Kitchen') => ({
  id, number: id, nameAr, type: 'Cash', fundId: fund, fundNameAr: fund === 'General' ? 'صندوق الخير العام' : 'صندوق المطبخ', fundKind: fund, balance: 500,
});
const KITCHEN = account('k', 'خزينة المطبخ', 'Kitchen');
const MAIN = account('g', 'الخزينة الرئيسية', 'General');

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
  let accounts: readonly ReturnType<typeof account>[];
  let held: (permission: string) => boolean;
  /** Each fails its next call, once. */
  let fails: Partial<Record<Step, { status: number; error: unknown }>>;
  let doc: Record<string, unknown>;
  const refuse = (step: Step, title: string, detail = '') => (fails[step] = { status: 409, error: { status: 409, title, detail, errors: { [title]: [detail] } } });

  beforeEach(() => {
    localStorage.clear();
    calls = [];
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
      const fund = req.params.get('fundId');
      switch (`${req.method} ${req.url}`) {
        case 'GET /api/finance/lookups/accounts':
          return ok(accounts.filter((a) => !fund || a.fundId === fund));
        case 'GET /api/finance/lookups/categories':
          return ok(['c', 'other'].map((id) => ({ id, code: id, nameAr: `بند ${id}`, direction: 'Expense', appliesTo: 'AnyFund', parentId: null })));
        case 'GET /api/finance/accounts':
          return ok(accounts);
        case 'GET /api/finance/entries/e1':
          return ok({ id: 'e1', number: 'ENT_1', openAmount: 40, partyName: 'مورد المستحق', fundId: 'General', fundNameAr: 'صندوق الخير العام' });
        case 'POST /api/finance/incomes':
        case 'POST /api/finance/expenses':
        case 'POST /api/finance/transfers':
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
    const names = async (label: string) => (await options(label)).map((o) => o.textContent!.trim().split(' — ')[0]);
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

  it('«قبض» starts with no account, on the general fund, whose accounts come first', async () => {
    const w = await open('Income');
    expect(w.el.querySelector('h2')!.textContent!.trim()).toBe('قبض جديد');
    expect([w.field('الحساب').value, w.text('tx-fund-name')]).toEqual(['', MAIN.fundNameAr]);
    expect(await w.names('الحساب')).toEqual([MAIN.nameAr, KITCHEN.nameAr]);
    await w.pick('الحساب', KITCHEN.nameAr);
    expect(w.text('tx-fund-name')).toBe(KITCHEN.fundNameAr);
  });

  it.each([
    ['Expense', [KITCHEN, MAIN]],
    ['Income', [KITCHEN]], // a caller who cannot see the general fund; the one account is not chosen for them
  ] as const)('«%s» with %o starts with neither an account nor a fund', async (type, seen) => {
    accounts = seen;
    const w = await open(type);
    expect([w.field('الحساب').value, w.text('tx-fund')]).toEqual(['', 'الصندوقيظهر بعد اختيار الحساب']);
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
    expect(sent('PUT', '/d1')).toMatchObject({ amount: 30, accountId: 'g', categoryId: 'c' });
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
    expect(w.text('transaction-create-error')).toBe('ينقصه قبل الترحيل: الحساب، البند، المبلغ.');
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

  it('a transfer names both funds and says when the money changes fund', async () => {
    const w = await open('Transfer');
    await w.pick('من حساب', MAIN.nameAr);
    await w.pick('إلى حساب', KITCHEN.nameAr);
    expect([w.text('tx-fund-from'), w.text('tx-fund-to')]).toEqual(['الصندوق: صندوق الخير العام', 'الصندوق: صندوق المطبخ']);
    expect(w.text('tx-transfer-note')).toBe('ينقل هذا التحويل المال بين صندوقين: من «صندوق الخير العام» إلى «صندوق المطبخ».');
    await w.fill('المبلغ', '40');
    await w.press('quick-second');
    expect(sent('POST', '/transfers')).toMatchObject({ fromAccountId: 'g', toAccountId: 'k', amount: 40 });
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
    expect([w.by('tx-party'), w.field('المبلغ').value, w.text('tx-fund-name')]).toEqual([null, '40', MAIN.fundNameAr]);
    await w.press('dialog-cancel');
    expect(w.host.closes).toBe(1); // what the entry filled is not typed

    await w.show('Expense', 'e1');
    expect(await w.names('الحساب')).toEqual([MAIN.nameAr]);
    await w.pick('الحساب', MAIN.nameAr);
    refuse('submit', 'Entry.OverSettled');
    await w.press('quick-second');
    await w.fill('المبلغ', '30');
    await w.press('quick-second');
    expect(sent('POST', '/expenses')).toMatchObject({ settlesEntryId: 'e1', payeeText: null });
    expect(sent('PUT', '/d1')).toMatchObject({ amount: 30, categoryId: 'forced', payeeText: 'مورد المستحق' });
  });
});
