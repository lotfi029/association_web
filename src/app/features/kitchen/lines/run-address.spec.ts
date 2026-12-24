import { HttpBackend, HttpErrorResponse, HttpResponse, provideHttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { detailRoutes } from '../../../app.pages';

@Component({ template: '' })
class Blank {}

const RUN = '0193a000-0000-7000-8000-000000000042';
const LINE = '0193a000-0000-7000-8000-000000000007';

/** Through the app's own route for the old address. */
describe('/kitchen/runs/<id>', () => {
  afterEach(() => TestBed.resetTestingModule());

  const visit = async (answer: () => unknown, held = true) => {
    const reads: string[] = [];
    const handle = (req: { url: string }) => (reads.push(req.url), answer());
    TestBed.configureTestingModule({
      providers: [
        provideRouter([...detailRoutes().filter((r) => r.canActivate), { path: '**', component: Blank }]),
        provideHttpClient(),
        { provide: HttpBackend, useValue: { handle } },
        { provide: PermissionService, useValue: { has: () => held, hasAny: () => held } },
      ],
    });
    await TestBed.inject(Router).navigateByUrl(`/kitchen/runs/${RUN}`);
    return { url: TestBed.inject(Router).url, reads };
  };

  it('opens the run\'s line on that run', async () => {
    const { url, reads } = await visit(() => of(new HttpResponse({ body: { id: RUN, lineId: LINE } })));
    expect(url).toBe(`/kitchen/lines/${LINE}?at=log&run=${RUN}`);
    expect(reads).toEqual([`/api/kitchen/production-runs/${RUN}`]);
  });

  it('a run that is gone says so in the server\'s words, on the lines', async () => {
    const { url } = await visit(() => throwError(() => new HttpErrorResponse({ status: 404, error: { title: 'Run.NotFound', status: 404, detail: 'التشغيلة غير موجودة.' } })));
    expect(url).toBe('/kitchen/production?tab=lines');
    expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['التشغيلة غير موجودة.']);
  });

  it('asks for nothing for who may not see the lines', async () => {
    const { url, reads } = await visit(() => of(new HttpResponse({ body: null })), false);
    expect([url, reads]).toEqual(['/not-authorized', []]);
  });
});
