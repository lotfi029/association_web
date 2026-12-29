import type { HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { InventoryPermissions } from '@core/permissions/permissions';
import { DEVICES, request, requestDetail, REQUESTS, Retire, unit, unitDetail } from './device.fixture';
import { DevicePage } from './device-page';
import { id, openScreen, Refusal, View, type Answer } from './lending.fixture';
import { LendingRetirementTab } from './retirement-tab';

const FREE = unit(5);
const REPAIR = unit(6, { status: 'UnderMaintenance', statusAr: 'في الصيانة', condition: 'Poor', conditionAr: 'ضعيف' });
const MADE = request(9, { items: [{ nameAr: 'كرسي متحرك', quantity: 2 }] });

const devices = (req: HttpRequest<unknown>): readonly unknown[] => [FREE, REPAIR].filter((u) => u.status === req.params.get('status'));
const reads: Answer = (req) => {
  if (req.url === DEVICES) return devices(req);
  if (req.url === `${REQUESTS}/${MADE.id}`) return requestDetail(MADE);
  return req.url === REQUESTS ? [] : undefined;
};

/** What a person does in the form on screen. */
async function opened(screen: Awaited<ReturnType<typeof openScreen>>) {
  const { dialog, settle, words } = screen;
  const label = (text: string): HTMLLabelElement => {
    const found = [...dialog()!.querySelectorAll('label')].find((l) => words(l).startsWith(text));
    if (!found) throw new Error(`no «${text}» in ${words(dialog())}`);
    return found;
  };
  const type = async (name: string, value: string): Promise<void> => {
    const input = document.getElementById(label(name).getAttribute('for')!) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
    await settle();
  };
  const boxes = (): string[] => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((b) => `${b.checked ? '✓ ' : ''}${words(b.closest('label'))}`);
  const tick = async (text: string): Promise<void> => {
    [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((b) => words(b.closest('label')).includes(text))!.click();
    await settle();
  };
  return { ...screen, type, boxes, tick };
}

const fromList = async (post: unknown, held: readonly string[] = [View, Retire], more: Answer = () => undefined) => {
  const screen = await openScreen(LendingRetirementTab, { held, answer: (req) => (req.method === 'POST' ? (typeof post === 'function' ? post(req) : post) : (more(req) ?? reads(req))) });
  await screen.press('طلب تكهين جديد');
  return opened(screen);
};

describe('«طلب تكهين جديد»', () => {
  it('from the list: takes devices of one warehouse, free or in maintenance, and why; the request it made opens', async () => {
    const { boxes, tick, type, press, sent, dialog, words } = await fromList({ id: MADE.id });
    expect(boxes()).toEqual([expect.stringMatching(/^كرسي متحرك.*AST_000005.*جيد/), expect.stringMatching(/^كرسي متحرك.*AST_000006.*ضعيف.*في الصيانة/)]);
    await tick('AST_000005');
    await tick('AST_000006');
    await type('السبب', 'Obsolete');
    await type('التفاصيل', 'طراز قديم');
    await press('تقديم الطلب', dialog());
    expect(sent('POST').map((c) => [c.url, c.body])).toEqual([
      [REQUESTS, { warehouseId: 'w1', reason: 'Obsolete', details: 'طراز قديم', disposalMethod: null, unitIds: [FREE.id, REPAIR.id], lines: [] }],
    ]);
    expect(TestBed.inject(Router).url).toContain(`open=${MADE.id}`);
    expect(words(dialog()!.querySelector('h2'))).toBe('كرسي متحرك ×2');
  });

  it('asks for something to retire before it asks the server, and says what the server refused', async () => {
    const { tick, press, sent, dialog } = await fromList(new Refusal(409, 'التفاصيل مطلوبة لهذا السبب.'));
    await press('تقديم الطلب', dialog());
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('اختر جهازًا واحدًا على الأقل.');
    expect(sent('POST')).toEqual([]);
    await tick('AST_000005');
    await press('تقديم الطلب', dialog());
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('التفاصيل مطلوبة لهذا السبب.');
  });

  it('from a device: that one is chosen already, and its page then leads to the request', async () => {
    let made = false;
    const waits = unitDetail(unit(5, { status: 'PendingRetirement', statusAr: 'بانتظار التكهين' }), { retirementRequestId: MADE.id, retirementNumber: MADE.number });
    const screen = await openScreen(DevicePage, {
      path: 'inventory/lending/devices/:id', held: [View, Retire],
      answer: (req) => {
        if (req.method === 'POST') return ((made = true), { id: MADE.id });
        return req.url === `${DEVICES}/${id(1)}` ? (made ? waits : unitDetail(FREE)) : reads(req);
      },
    });
    await screen.press('طلب تكهين');
    const { boxes, press, sent, dialog, el } = await opened(screen);
    expect(boxes().filter((b) => b.startsWith('✓'))).toEqual([expect.stringContaining('AST_000005')]);
    await press('تقديم الطلب', dialog());
    expect(sent('POST').map((c) => (c.body as { unitIds: unknown }).unitIds)).toEqual([[FREE.id]]);
    expect(dialog()).toBeNull();
    expect(el.textContent).toContain('فتح طلب التكهين');
  });

  describe('«المزيد من التفاصيل»', () => {
    const { Products, Stock } = InventoryPermissions;
    const item = (n: string, nameAr: string, isLendable: boolean) => ({ id: n, code: n, nameAr, stockUomId: 'u1', isActive: true, isLendable, kind: 'Stock' });
    const balance = (n: string, nameAr: string, qty: number) => ({ id: n, code: n, nameAr, qty, value: 0, rate: null, minQty: null, belowMinimum: false });
    const stock: Answer = (req) => {
      if (req.url === '/api/inventory/items') return [item('p1', 'كرسي متحرك', true), item('p7', 'بطانية', false)];
      if (req.url === '/api/inventory/uoms') return [];
      if (req.url === '/api/inventory/reports/stock-balance') return { asOf: '2026-05-01', totalQty: 9, totalValue: 0, totalCount: 2, rows: [balance('p1', 'كرسي متحرك', 3), balance('p7', 'بطانية', 6)] };
      return undefined;
    };

    it('an ordinary item goes out by its quantity, no more than the warehouse has; a device never does', async () => {
      const { type, press, sent, dialog } = await fromList({ id: MADE.id }, [View, Retire, Products.View, Stock.View], stock);
      await press('المزيد من التفاصيل', dialog());
      await press('إضافة صنف بالكمية', dialog());
      const items = [...dialog()!.querySelectorAll('[data-testid="rtr-lines-new"] option')].map((o) => o.textContent!.trim());
      expect(items.some((o) => o.includes('بطانية') && o.includes('6'))).toBe(true);
      expect(items.some((o) => o.includes('كرسي متحرك'))).toBe(false);
      await type('الصنف', 'p7');
      await type('الكمية', '7');
      await press('تقديم الطلب', dialog());
      expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('الكمية أكبر من رصيد الصنف في المخزن.');
      expect(sent('POST')).toEqual([]);
      await type('الكمية', '4');
      await press('تقديم الطلب', dialog());
      expect(sent('POST').map((c) => c.body)).toEqual([expect.objectContaining({ unitIds: [], lines: [{ productId: 'p7', quantity: 4 }] })]);
    });

    it('who may not read the balances is not offered an item by its quantity, and the balances are not asked for', async () => {
      const { press, dialog, calls } = await fromList({ id: MADE.id });
      await press('المزيد من التفاصيل', dialog());
      expect(dialog()!.textContent).not.toContain('إضافة صنف بالكمية');
      expect(calls.some((c) => c.url.includes('stock-balance'))).toBe(false);
    });

    it('a photo and the minutes go up after the request; one that fails leaves the request made', async () => {
      const post = (req: HttpRequest<unknown>): unknown => (req.url === REQUESTS ? { id: MADE.id } : req.params.get('kind') === 'Photo' ? { id: 'a1' } : new Refusal(413, 'حجم الملف أكبر من المسموح.'));
      const { tick, press, sent, dialog, settle } = await fromList(post);
      await tick('AST_000005');
      await press('المزيد من التفاصيل', dialog());
      for (const input of [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="file"]')]) {
        Object.defineProperty(input, 'files', { value: [new File(['x'], 'x.png', { type: 'image/png' })] });
        input.dispatchEvent(new Event('change'));
      }
      await settle();
      await press('تقديم الطلب', dialog());
      expect(sent('POST').map((c) => `${c.url} ${c.params.get('kind') ?? ''}`.trim())).toEqual([
        REQUESTS, `${REQUESTS}/${MADE.id}/attachments Photo`, `${REQUESTS}/${MADE.id}/attachments Other`,
      ]);
      expect(TestBed.inject(Router).url).toContain(`open=${MADE.id}`);
    });
  });
});
