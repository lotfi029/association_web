import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { DiscoveryApiService } from '@data/reference/discovery-api.service';
import { HomePage } from './home-page';

const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('HomePage', () => {
  let fixture: ComponentFixture<HomePage>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function show(held: readonly string[], counts: Readonly<Record<string, number>> = {}, awaited: readonly string[] = []): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), displayName: () => 'سارة' } },
        { provide: NavBadgeService, useValue: { count: (key: string) => counts[key] ?? null, pending: (key: string) => awaited.includes(key) } },
        { provide: KitchenMealsOutApiService, useValue: { batches: () => of([{ remaining: 300 }, { remaining: 20 }]) } },
        { provide: DiscoveryApiService, useValue: { activity: () => of([]) } },
      ],
    });
    fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('opens with the greeting, then «ماذا تريد أن تضيف؟»', async () => {
    await show(['Inventory.StockEntries.Create', 'Inventory.StockEntries.View']);
    expect(text(el().querySelector('h1'))).toBe('مرحبًا، سارة');
    expect(text(el().querySelector('[data-testid="home-date"]'))).not.toBe('');
    expect([...el().querySelectorAll('h1, h2')].slice(0, 2).map(text)).toEqual(['مرحبًا، سارة', 'ماذا تريد أن تضيف؟']);
    expect(el().querySelector('[data-testid="home-pages"]')).toBeNull();
  });

  it('gives who may create nothing the list of their own pages instead', async () => {
    await show(['Inventory.StockEntries.View', 'Kitchen.Stock.View']);
    expect(text(el())).not.toContain('ماذا تريد أن تضيف؟');
    const pages = [...el().querySelectorAll('[data-testid="home-pages"] a')].map(text);
    expect(pages).toContain('المستندات');
  });

  it('says how many matters wait, or that none does', async () => {
    const held = ['Inventory.StockEntries.View', 'Finance.Transactions.View'];
    await show(held);
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('لا شيء مطلوب منك الآن');
    TestBed.resetTestingModule();
    await show(held, { dDoc: 4 });
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('أمر واحد ينتظر إجراءً منك');
    TestBed.resetTestingModule();
    await show(held, { dDoc: 4, trDoc: 2, fRev: 9 });
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('3 أمور تنتظر إجراءً منك');
  });

  it('shows only the date while a count is awaited, or when its read failed', async () => {
    const held = ['Inventory.StockEntries.View', 'Finance.Transactions.View'];
    await show(held, { dDoc: 4 }, ['fRev']);
    expect(el().querySelector('[data-testid="home-waiting"]')).toBeNull();
    expect(text(el().querySelector('.pagehead p'))).toBe(text(el().querySelector('[data-testid="home-date"]')));
    // A count that has no row here says nothing about what waits here.
    TestBed.resetTestingModule();
    await show(held, { dDoc: 4 }, ['needsNow']);
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('أمر واحد ينتظر إجراءً منك');
  });

  it('still shows each figure of the old hero card, lower on the page', async () => {
    await show(['Inventory.StockEntries.View', 'Kitchen.Stock.View', 'Finance.Transactions.View'], { dDoc: 4, fRev: 9 });
    expect(text(el().querySelector('[data-attention-id="count:fRev"]'))).toContain('9 حركات تلقائية تحتاج مراجعة');
    expect(text(el().querySelector('[data-today-id="drafts"]'))).toContain('4');
    expect(text(el().querySelector('[data-today-id="portions"]'))).toContain('320');
  });
});
