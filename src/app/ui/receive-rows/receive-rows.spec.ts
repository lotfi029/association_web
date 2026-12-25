import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AmsReceiveRows, type ReceiveRow } from './receive-rows';

const RICE: ReceiveRow = { id: 'l1', nameAr: 'أرز', unitAr: 'كجم', remaining: 5, price: 30 };
const OIL: ReceiveRow = { id: 'l2', nameAr: 'زيت', unitAr: 'لتر', remaining: 2.5, price: null };

/** association_docs#97: receiving a purchase in its rows - the order's window now, a production line's next (#91). */
describe('AmsReceiveRows', () => {
  let fixture: ComponentFixture<AmsReceiveRows>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const row = (name: string): HTMLElement => el().querySelector<HTMLElement>(`[role="group"][aria-label="${name}"]`)!;
  const field = (name: string, label: string): HTMLInputElement => {
    const found = [...row(name).querySelectorAll('label')].find((l) => l.textContent!.trim() === label)!;
    return row(name).querySelector<HTMLInputElement>(`#${found.getAttribute('for')}`)!;
  };
  const type = (name: string, label: string, value: string): void => {
    field(name, label).value = value;
    field(name, label).dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const read = () => {
    const entry = fixture.componentInstance.read();
    fixture.detectChanges();
    return entry;
  };
  const alert = (): string | undefined => el().querySelector('[role="alert"]')?.textContent?.trim();

  beforeEach(() => {
    fixture = TestBed.createComponent(AmsReceiveRows);
    fixture.componentRef.setInput('rows', [RICE, OIL]);
    fixture.componentRef.setInput('number', (v: number) => String(v));
    fixture.componentRef.setInput('money', (v: number) => `${v} ج.م.`);
    fixture.detectChanges();
  });

  it('starts filled with what remains and the known price', () => {
    expect(row('أرز').textContent).toContain('الباقي 5 كجم');
    expect(field('أرز', 'المستلم').value).toBe('5');
    expect(field('أرز', 'السعر').value).toBe('30');
    expect(field('زيت', 'السعر').value).toBe('');
  });

  it('has no total while something that arrived has no price; a row with no quantity adds nothing', () => {
    const total = () => el().querySelector('.ams-receive__total strong')!.textContent!.trim();
    expect(total()).toBe('—');
    type('زيت', 'السعر', '10');
    expect(total()).toBe('175 ج.م.');
    type('زيت', 'السعر', '');
    expect(total()).toBe('—');
    for (const none of ['', '0']) {
      type('زيت', 'المستلم', none);
      expect(total()).toBe('150 ج.م.');
    }
  });

  it('reads what arrived: a row with no quantity stays open in the order', () => {
    type('أرز', 'المستلم', '3');
    type('أرز', 'السعر', '31.5');
    type('زيت', 'المستلم', '');
    row('أرز').querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(read()).toEqual({ request: { lines: [{ purchaseOrderLineId: 'l1', qty: 3, rate: 31.5, updatePrice: true }], notes: null }, invoice: null });
    expect(alert()).toBeUndefined();
  });

  it('refuses more than was ordered in words, on the row that has it', () => {
    type('أرز', 'المستلم', '6');
    expect(read()).toBeNull();
    expect(alert()).toBe('كمية «أرز» أكبر من الباقي في الأمر (5 كجم).');
    expect(field('أرز', 'المستلم').getAttribute('aria-invalid')).toBe('true');
    type('أرز', 'المستلم', '5');
    expect(alert()).toBeUndefined();
    expect(field('أرز', 'المستلم').getAttribute('aria-invalid')).toBeNull();
  });

  it('asks for the price of what arrived, for a quantity above zero, and for one item at least', () => {
    expect(read()).toBeNull();
    expect(alert()).toBe('أدخل السعر الفعلي لـ«زيت».');
    type('زيت', 'المستلم', '-1');
    expect(read()).toBeNull();
    expect(alert()).toBe('كمية «زيت» يجب أن تكون أكبر من صفر.');
    type('زيت', 'المستلم', '0');
    type('أرز', 'المستلم', '');
    expect(read()).toBeNull();
    expect(alert()).toBe('أدخل كمية صنف واحد على الأقل.');
  });

  it('keeps what was typed when the order is read again, and starts over after a receipt', () => {
    type('زيت', 'المستلم', '');
    type('أرز', 'المستلم', '3');
    fixture.componentRef.setInput('rows', [{ ...RICE }, { ...OIL }]);
    fixture.detectChanges();
    expect(field('أرز', 'المستلم').value).toBe('3');

    fixture.componentInstance.reset();
    fixture.componentRef.setInput('rows', [{ ...RICE, remaining: 2 }, OIL]);
    fixture.detectChanges();
    expect(field('أرز', 'المستلم').value).toBe('2');
    expect(field('زيت', 'المستلم').value).toBe('2.5');
  });

  it('carries the notes and the supplier\'s invoice, and drops both after a receipt', () => {
    type('زيت', 'المستلم', '');
    const notes = el().querySelector<HTMLInputElement>('[data-testid="receive-notes"] input')!;
    notes.value = ' وصل ناقصًا ';
    notes.dispatchEvent(new Event('input'));
    const invoice = new File(['x'], 'invoice.pdf', { type: 'application/pdf' });
    const chooser = el().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(chooser, 'files', { value: [invoice] });
    chooser.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const entry = read()!;
    expect(entry.request.notes).toBe('وصل ناقصًا');
    expect(entry.invoice).toBe(invoice);

    fixture.componentInstance.reset();
    fixture.detectChanges();
    expect(el().textContent).not.toContain('invoice.pdf');
    type('زيت', 'المستلم', '');
    expect(read()).toMatchObject({ request: { notes: null }, invoice: null });
  });
});
