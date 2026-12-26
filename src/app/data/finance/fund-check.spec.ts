import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fundCheck, type FundCheckSource } from './fund-check';

const NEED = '/api/needs/n1';
const CHECK = `${NEED}/fund-check`;
const answer = { fundId: 'f1', fundNameAr: 'الزكاة', isActive: true, amount: 500, balance: 1200, waiting: 300, missing: 0, enough: true };

/** association_docs#138: one read for the record in the window; without an answer the window has nothing to show. */
describe('fundCheck', () => {
  let http: HttpTestingController;
  const source = signal<FundCheckSource | null>(null);
  const settle = async (): Promise<void> => {
    TestBed.tick();
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
  };
  const start = () => TestBed.runInInjectionContext(() => fundCheck(source));
  /** The window with the record read, and its check asked for. */
  const opened = async () => {
    const check = start();
    source.set({ url: NEED, record: {} });
    await settle();
    return { check, request: http.expectOne(CHECK) };
  };

  beforeEach(() => {
    source.set(null);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('asks nothing without a record, then once at its own address', async () => {
    const check = start();
    await settle();
    http.expectNone(() => true);
    source.set({ url: NEED, record: {} });
    await settle();
    expect(check()).toBeNull();
    http.expectOne(CHECK).flush(answer);
    await settle();
    expect(check()).toEqual(answer);
  });

  it('asks again when the record was read again, and keeps the last answer until the new one', async () => {
    const { check, request } = await opened();
    request.flush(answer);
    await settle();
    source.set({ url: NEED, record: {} });
    await settle();
    expect(check()).toEqual(answer);
    http.expectOne(CHECK).flush({ ...answer, enough: false, missing: 50 });
    await settle();
    expect(check()?.missing).toBe(50);
  });

  it('another record shows nothing of the one before, and one that can send no more asks nothing', async () => {
    const { check, request } = await opened();
    request.flush(answer);
    await settle();
    source.set({ url: '/api/needs/n2', record: {} });
    await settle();
    expect(check()).toBeNull();
    http.expectOne('/api/needs/n2/fund-check').flush(answer);
    await settle();
    source.set(null);
    await settle();
    expect(check()).toBeNull();
  });

  it('nothing to check (204) is nothing to show', async () => {
    const { check, request } = await opened();
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();
    expect(check()).toBeNull();
  });

  it.each([403, 404, 500])('a failed read (%i) is nothing to show, and is not repeated', async (status) => {
    const { check, request } = await opened();
    request.flush(null, { status, statusText: 'Failed' });
    await settle();
    await settle();
    expect(check()).toBeNull();
  });
});
