import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { todayCairo } from '@util/date';
import { SpnDueTab } from './spn-due-tab';

afterEach(() => TestBed.resetTestingModule());

/** The API answers no due after today, so a range that starts today hides every overdue row. */
it('SpnDueTab opens on everything due up to today, overdue rows included', async () => {
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
      { provide: PermissionService, useValue: { has: () => true } },
      { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
    ],
  });
  const fixture = TestBed.createComponent(SpnDueTab);
  fixture.detectChanges();
  await new Promise((r) => setTimeout(r));
  const { params } = TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/due')).request;
  expect.soft(params.has('from')).toBe(false);
  expect(params.get('to')).toBe(todayCairo());
});
