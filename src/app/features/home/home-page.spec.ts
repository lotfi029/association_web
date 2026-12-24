import { type HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import { DiscoveryApiService } from '@data/reference/discovery-api.service';
import { HomePage } from './home-page';

const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('HomePage', () => {
  let fixture: ComponentFixture<HomePage>;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;

  /** Not `whenStable`: the reads of the drafts stay open until a test answers them. */
  const tick = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done));
    fixture.detectChanges();
  };

  async function show(held: readonly string[], counts: Readonly<Record<string, number>> = {}, awaited: readonly string[] = []): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), displayName: () => 'سارة', employeeId: () => 'me' } },
        { provide: NavBadgeService, useValue: { count: (key: string) => counts[key] ?? null, pending: (key: string) => awaited.includes(key), failed: () => false } },
        { provide: KitchenMealsOutApiService, useValue: { batches: () => of([{ remaining: 300 }, { remaining: 20 }]) } },
        { provide: DiscoveryApiService, useValue: { activity: () => of([]) } },
      ],
    });
    fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    await tick();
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
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('4 أمور تنتظر إجراءً منك');
    TestBed.resetTestingModule();
    await show(held, { trDoc: 1 });
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('أمر واحد ينتظر إجراءً منك');
    TestBed.resetTestingModule();
    await show(held, { dDoc: 4, trDoc: 2, fRev: 9 });
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('15 أمرًا ينتظر إجراءً منك');
  });

  it('shows only the date while a count is awaited, or when its read failed', async () => {
    const held = ['Inventory.StockEntries.View', 'Finance.Transactions.View'];
    await show(held, { dDoc: 4 }, ['fRev']);
    expect(el().querySelector('[data-testid="home-waiting"]')).toBeNull();
    expect(text(el().querySelector('.pagehead p'))).toBe(text(el().querySelector('[data-testid="home-date"]')));
    // A count this person has no place for says nothing about what waits for them.
    TestBed.resetTestingModule();
    await show(held, { dDoc: 4 }, ['needsNow']);
    expect(text(el().querySelector('[data-testid="home-waiting"]'))).toBe('4 أمور تنتظر إجراءً منك');
  });

  it('still shows each figure of the old hero card, on the card of its module', async () => {
    await show(['Inventory.StockEntries.View', 'Kitchen.Stock.View', 'Finance.Transactions.View'], { dDoc: 4, fRev: 9 });
    expect(text(el().querySelector('[data-home-card="fin"] [data-work="fRev"]'))).toContain('9 حركات تلقائية تحتاج مراجعة');
    expect(text(el().querySelector('[data-home-card="inv"] [data-work="dDoc"]'))).toContain('4 مستندات مخزون مسودة');
    expect(text(el().querySelector('[data-home-card="kit"] [data-testid="home-figure"]'))).toContain('320');
  });

  describe('«أكمل ما بدأته»', () => {
    const LINE = { id: 'l1', number: 'PL-2026-0009', plannedDate: '2026-12-23', mealNameAr: 'أرز بالدجاج', createdByEmployeeId: 'me' };
    const drafts = () => el().querySelector('[data-testid="home-drafts"]');
    const isDraftsRead = (r: HttpRequest<unknown>) => r.url === '/api/kitchen/production-lines' && r.params.get('status') === 'Draft';
    const answer = async () => {
      TestBed.inject(HttpTestingController).expectOne(isDraftsRead).flush([LINE]);
      await tick();
    };

    it('stands under the buttons, and gives way to the search and the full list', async () => {
      await show(['Kitchen.Production.View', 'Kitchen.Production.Create']);
      await answer();
      const buttons = el().querySelector('[data-testid="home-create-usual"]')!;
      expect(buttons.compareDocumentPosition(drafts()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(el().querySelector('[data-testid="home-create"]')!.contains(drafts())).toBe(true);
      const all = el().querySelector<HTMLButtonElement>('[data-testid="home-create-all"]')!;
      all.click();
      fixture.detectChanges();
      expect(drafts()).toBeNull();
      all.click();
      fixture.detectChanges();
      // Still there, and not asked for again.
      expect(text(drafts())).toContain('أرز بالدجاج');
      TestBed.inject(HttpTestingController).expectNone(isDraftsRead);
    });

    it('stands below the box on a phone', async () => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('560'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
      try {
        await show(['Kitchen.Production.View', 'Kitchen.Production.Create']);
        await answer();
        const box = el().querySelector('[data-testid="home-create"]')!;
        expect(text(drafts())).toContain('أرز بالدجاج');
        expect(box.contains(drafts())).toBe(false);
        expect(box.compareDocumentPosition(drafts()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('shows to who may create nothing now but still has a draft', async () => {
      await show(['Kitchen.Production.View']);
      await answer();
      expect(text(drafts())).toContain('أرز بالدجاج');
    });
  });
});
