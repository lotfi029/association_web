import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import type { SpnCloseCheck } from '@data/sponsors/models/spn.model';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { SpnCloseWindow } from './spn-close-window';

const FUNDS = [
  { id: 'gen', nameAr: 'صندوق الخير العام', kind: 'General', isActive: true, parentFundId: null, balance: 1000 },
  { id: 'spo', nameAr: 'صندوق الكفالات', kind: 'Other', isActive: true, parentFundId: null, balance: 0 },
  { id: 'p1', nameAr: 'برنامج أ', kind: 'Other', isActive: true, parentFundId: 'spo', balance: 650 },
];

/** association_docs#221: closing a program from its own window. */
describe('SpnCloseWindow', () => {
  async function opened(check: SpnCloseCheck) {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: FundScopeStore, useValue: { all: () => FUNDS, canRead: () => true, ensureLoaded: () => undefined, reload: () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(SpnCloseWindow);
    let done = 0;
    fixture.componentInstance.done.subscribe(() => done++);
    fixture.componentRef.setInput('program', { sponsorshipId: 's1' });
    const http = TestBed.inject(HttpTestingController);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 4; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    await settle();
    for (const r of http.match((q) => q.url === '/api/spn/sponsorships/s1')) r.flush({ sponsorship: { id: 's1', nameAr: 'برنامج أ', fundId: 'p1' } });
    for (const r of http.match((q) => q.url === '/api/spn/sponsorships/s1/close-check')) r.flush(check);
    await settle();
    for (const r of http.match((q) => q.url === '/api/spn/sponsorships/s1/close-check')) r.flush(check);
    await settle();
    const has = (id: string) => root.querySelector(`[data-testid="${id}"]`) !== null;
    const save = async (): Promise<void> => {
      root.querySelector<HTMLButtonElement>('[data-testid="dialog-save"] button')!.click();
      await settle();
    };
    return { http, root, has, save, settle, done: () => done };
  }

  it('an empty pocket asks for nothing', async () => {
    const w = await opened({ hasMoney: false, waiting: 0, canMove: false, balance: null, parts: [] });
    expect([w.has('spn-close-to'), w.has('spn-close-reason'), w.has('spn-close-blocked')]).toEqual([false, false, false]);
    await w.save();
    const sent = w.http.expectOne('/api/spn/sponsorships/s1/close');
    expect(Object.keys(sent.request.body as object)).toEqual(['on']);
    sent.flush(null);
    await w.settle();
    expect(w.done()).toBe(1);
  });

  it('money left asks where to and why, and sends nothing without the reason', async () => {
    const w = await opened({ hasMoney: true, waiting: 0, canMove: true, balance: 650, parts: [{ accountNameAr: 'البنك', amount: 250 }, { accountNameAr: 'الخزينة', amount: 400 }] });
    expect(w.root.textContent).toContain('1,650.00');
    await w.save();
    w.http.expectNone('/api/spn/sponsorships/s1/close');
    expect(w.has('spn-close-error')).toBe(true);
    const reason = w.root.querySelector<HTMLTextAreaElement>('[data-testid="spn-close-reason"] textarea')!;
    reason.value = 'انتهى';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
    await w.settle();
    await w.save();
    expect(w.http.expectOne('/api/spn/sponsorships/s1/close').request.body).toMatchObject({ toFundId: 'gen', reason: 'انتهى' });
  });

  it('a waiting document, or money the caller may not move, stops it before it is asked', async () => {
    let w = await opened({ hasMoney: true, waiting: 2, canMove: true, balance: 5, parts: [] });
    expect([w.has('spn-close-blocked'), w.has('dialog-save'), w.has('spn-close-reason')]).toEqual([true, false, false]);
    TestBed.resetTestingModule();
    w = await opened({ hasMoney: true, waiting: 0, canMove: false, balance: null, parts: [] });
    expect([w.has('spn-close-blocked'), w.has('dialog-save')]).toEqual([true, false]);
  });
});
