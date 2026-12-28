import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnDueTab } from './spn-due-tab';

const row = (id: string, patch: object = {}): object => ({
  sponsorshipId: 's1', sponsorshipNumber: 'SPN_000001', sponsorshipNameAr: 'كفالة', assignmentId: id, needId: id, needNumber: 'SPD_000001', titleAr: 'مصروف',
  recipient: null, beneficiaryNameAr: null, day: '2026-12-01', kind: 'Cash', amount: 100, quantity: null, memberNameAr: null, funding: 'Member', isCashAlternative: false, fundId: 'f1',
  ...patch,
});

/** `total` in the answer is the number of due rows; the tile once showed it as money (three rows read «3.00»). */
describe('SpnDueTab «إجمالي المستحق»', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function tiles(due: object): Promise<(key: string, part?: 'value' | 'detail') => string | undefined> {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(SpnDueTab);
    const http = TestBed.inject(HttpTestingController);
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      for (const call of http.match(() => true)) call.flush(call.request.url.endsWith('/due') ? due : []);
    }
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return (key, part = 'value') => host.querySelector(`[data-kpi="${key}"] .ams-kpi__${part}`)?.textContent?.trim();
  }

  it('adds every row: cash, held and in-kind, and says how much of it is in-kind', async () => {
    const tile = await tiles({
      to: '2026-12-26', total: 3, cashTotal: 800, heldTotal: 100,
      rows: [row('a1', { amount: 800 }), row('a2', { funding: 'Held' }), row('a3', { kind: 'Goods', amount: 40, quantity: 4 })],
    });
    expect.soft(tile('total')).toBe('940.00 ج.م.');
    expect.soft(tile('total', 'detail')).toBe('منه قيمة العيني: 40.00 ج.م.');
    expect.soft(tile('cash')).toBe('800.00 ج.م.');
    expect.soft(tile('held')).toBe('100.00 ج.م.');
    expect(tile('rows')).toBe('3');
  });

  it('says nothing about in-kind when every row is cash', async () => {
    const tile = await tiles({ to: '2026-12-26', total: 2, cashTotal: 350.5, heldTotal: 0, rows: [row('a1', { amount: 250.5 }), row('a2')] });
    expect(tile('total')).toBe('350.50 ج.م.');
    expect(tile('total', 'detail')).toBeUndefined();
  });

  it('never shows a part of the money as the total when the server cut the rows', async () => {
    const tile = await tiles({ to: '2026-12-26', total: 5, cashTotal: 500, heldTotal: 0, rows: [row('a1'), row('a2')] });
    expect(tile('total')).toBe('—');
    expect(tile('total', 'detail')).toContain('ضيّق الفترة');
  });

  it('shows the server\'s own total when it sends one, also for a list it cut', async () => {
    const tile = await tiles({ to: '2026-12-26', total: 5, cashTotal: 500, heldTotal: 0, dueTotal: 1234.5, rows: [row('a1'), row('a2', { kind: 'Goods' })] });
    expect(tile('total')).toBe('1,234.50 ج.م.');
    expect(tile('total', 'detail')).toBeUndefined();
  });
});
