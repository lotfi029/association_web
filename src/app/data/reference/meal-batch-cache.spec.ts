import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionResets } from '@core/auth/session-resets';
import { MealBatchCache } from './meal-batch-cache';
import { ReferenceStore } from './reference-store';

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

/** CR-WEB WEB-5: `clear()` (every `invalidateAll`) drops a fetch in flight; `invalidateAll` runs the session resets. */
describe('MealBatchCache / invalidateAll (WEB-5)', () => {
  let http: HttpTestingController;
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('clear drops a fetch in flight and lets the id be fetched again', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const cache = TestBed.inject(MealBatchCache);
    cache.resolve(['b1']);
    const first = http.expectOne((r) => r.url.includes('/api/kitchen/meal-batches/b1'));
    cache.clear();
    first.flush({ id: 'b1' });
    await settle();
    expect(cache.byId().has('b1')).toBe(false);
    cache.resolve(['b1']);
    http.expectOne((r) => r.url.includes('/api/kitchen/meal-batches/b1')).flush({ id: 'b1' });
    await settle();
    expect(cache.byId().has('b1')).toBe(true);
  });

  it('invalidateAll runs every registered session reset', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    let resets = 0;
    TestBed.inject(SessionResets).register(() => resets++);
    TestBed.inject(ReferenceStore).invalidateAll();
    expect(resets).toBe(1);
  });
});
