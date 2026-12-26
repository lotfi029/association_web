import { HttpBackend, HttpErrorResponse, HttpRequest, HttpResponse, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { EntryDrawer } from './entry-drawer';

const ENTRY = '/api/finance/entries/e1';

describe('EntryDrawer', () => {
  it('an entry that wrote a loan off: the refused reversal shows the server\'s text and leads to the loan', async () => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const entry = { id: 'e1', number: 'EN_1', template: 'Forgive', status: 'Approved', date: '2026-12-20', amount: 100, fundNameAr: 'صندوق', description: 'إعفاء', loanId: 'l1' };
    const detail = 'نص الخادم عن إعفاء القرض.';
    const handle = (req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> => {
      if (req.method === 'POST') return throwError(() => new HttpErrorResponse({ status: 409, error: { title: 'Entry.WriteOffOnLoan', status: 409, detail } }));
      return req.url === ENTRY ? of(new HttpResponse({ status: 200, body: entry })) : NEVER;
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => true, hasAny: () => true, employeeId: () => null } },
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
      ],
    });
    const fixture = TestBed.createComponent(EntryDrawer);
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 6; i++) {
        fixture.detectChanges();
        await new Promise((r) => setTimeout(r));
      }
    };
    fixture.componentRef.setInput('entryId', 'e1');
    await settle();
    fixture.componentInstance['openPanel']('reverse');
    fixture.componentInstance['reason'].set('خطأ');
    await fixture.componentInstance['reverse'](fixture.componentInstance['value']()!);
    await settle();
    const said = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="entry-action-error"]')!;
    expect(said.textContent).toContain(detail);
    expect(said.querySelector('[data-testid="entry-to-loan"]')?.getAttribute('href')).toBe('/finance/loans/l1');
  });
});
