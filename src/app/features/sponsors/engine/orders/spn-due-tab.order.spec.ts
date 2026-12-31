import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { ToastBus } from '@util/toast-bus';
import { SpnDueTab } from './spn-due-tab';

const row = (of: string, id: string, patch: object = {}): object => ({
  sponsorshipId: of, sponsorshipNumber: `SPS_${of}`, sponsorshipNameAr: 'كفالة', assignmentId: id, needId: id, needNumber: 'SNE_000001', titleAr: 'مصروف',
  recipient: null, beneficiaryNameAr: null, day: '2026-12-01', kind: 'Cash', amount: 100, quantity: null, memberNameAr: null, funding: 'Member', isCashAlternative: false, fundId: 'f1',
  ...patch,
});

/** `?order=<sponsorship>` (association_docs#299): a notification opens the order of what is due for one sponsorship. */
describe('SpnDueTab at an order', () => {
  afterEach(() => TestBed.resetTestingModule());

  async function opened(rows: readonly { sponsorshipId?: string }[], address = '/due?order=s1') {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'due', component: SpnDueTab }]), provideHttpClient(), provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => true } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const harness = await RouterTestingHarness.create(address);
    const http = TestBed.inject(HttpTestingController);
    const sent: unknown[] = [];
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 6; i++) {
        harness.detectChanges();
        await new Promise((r) => setTimeout(r));
        for (const call of http.match(() => true).filter((c) => !c.cancelled)) {
          const { url, method, params, body } = call.request;
          if (method !== 'GET') sent.push(body);
          const of = params.get('sponsorshipId');
          if (url.endsWith('/due')) call.flush({ to: '2026-12-30', total: 0, cashTotal: 0, heldTotal: 0, rows: rows.filter((r) => !of || r.sponsorshipId === of) });
          else call.flush(method === 'GET' ? [] : { id: 'o1' });
        }
      }
      harness.detectChanges();
    };
    await settle();
    const form = () => harness.routeNativeElement!.querySelector<HTMLElement>('[data-testid="spn-order-create"] [role="dialog"], [data-testid="spn-order-create"][role="dialog"]');
    return { harness, settle, sent, form, url: () => TestBed.inject(Router).url };
  }

  it('its due rows are chosen, of one kind, and the form is open; nothing is sent until «إعداد»', async () => {
    const page = await opened([row('s1', 'a1'), row('s1', 'a2'), row('s1', 'a3', { kind: 'Goods' }), row('s2', 'b1')]);
    expect(page.form()?.textContent).toContain('2 بندًا من كفالة SPS_s1');
    expect(page.url()).toBe('/due');
    expect(page.sent).toEqual([]);
    page.form()!.querySelector<HTMLButtonElement>('[data-testid="dialog-save"] button')!.click();
    await page.settle();
    expect(page.sent).toEqual([{ sponsorshipId: 's1', kind: 'Cash', rows: [{ assignmentId: 'a1', day: '2026-12-01' }, { assignmentId: 'a2', day: '2026-12-01' }], notes: null }]);
  });

  it('another one is opened while the page stays', async () => {
    const page = await opened([row('s1', 'a1'), row('s2', 'b1')], '/due');
    expect(page.form()).toBeNull();
    await TestBed.inject(Router).navigateByUrl('/due?order=s2');
    await page.settle();
    expect(page.form()?.textContent).toContain('SPS_s2');
  });

  it('one with nothing due any more says so, and no form opens', async () => {
    const page = await opened([row('s2', 'b1')]);
    expect(page.form()).toBeNull();
    expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['لا مستحق لهذه الكفالة بلا أمر صرف الآن.']);
    expect(page.url()).toBe('/due');
  });
});
