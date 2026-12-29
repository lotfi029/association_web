import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PAGE_SIZE, FacetQuery, FIT_PAGE_SIZE, lastPage, PagingQuery, readFacets, readPage, readPageSize } from './paging-query';

describe('paging-query helpers', () => {
  it('reads a 1-based page; anything else is page 1', () => {
    expect(readPage('3')).toBe(3);
    expect(readPage(null)).toBe(1);
    expect(readPage('0')).toBe(1);
    expect(readPage('2.5')).toBe(1);
    expect(readPage('x')).toBe(1);
  });

  it('reads a size only from the offered options', () => {
    expect(readPageSize('100', 50)).toBe(100);
    expect(readPageSize('37', 50)).toBe(50);
    expect(readPageSize(null, 20)).toBe(20);
  });

  it('counts the last page, at least 1', () => {
    expect(lastPage(248, 20)).toBe(13);
    expect(lastPage(0, 20)).toBe(1);
  });
});

describe('PagingQuery', () => {
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    query = new BehaviorSubject(convertToParamMap({ page: '3', pageSize: '20', tab: 'all' }));
    navigate = vi.fn(() => Promise.resolve(true));
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { queryParamMap: query.asObservable(), snapshot: { queryParamMap: query.value } } },
      ],
    });
  });

  const create = (reset?: () => unknown, options?: ConstructorParameters<typeof PagingQuery>[1]) =>
    TestBed.runInInjectionContext(() => new PagingQuery(reset, options));

  it('reads the page and the size from the URL', () => {
    const p = create();
    expect(p.page()).toBe(3);
    expect(p.pageSize()).toBe(20);
  });

  it('sends the wire page in the endpoint base', () => {
    expect(create().params()).toEqual({ page: '2', pageSize: '20' });
    expect(create(undefined, { firstPage: 1 }).params()).toEqual({ page: '3', pageSize: '20' });
  });

  it('writes page and size by merging, dropping the defaults', () => {
    const p = create();
    p.changed({ page: 5, pageSize: 100 });
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: { page: 5, pageSize: 100 },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    }));
    // RD2 (A3): the default is 20 now - 20 is dropped from the URL, 50 is kept.
    p.changed({ page: 1, pageSize: 20 });
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: null, pageSize: null } }));
    p.changed({ page: 1, pageSize: 50 });
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: null, pageSize: 50 } }));
  });

  it('fit: true keeps the measured rows itself, and is not ready before them', () => {
    query.next(convertToParamMap({}));
    const p = create(undefined, { fit: true });
    expect([p.sizeReady(), p.pageSize()]).toEqual([false, DEFAULT_PAGE_SIZE]);
    p.fitTo(8);
    expect([p.sizeReady(), p.fitting(), p.pageSize()]).toEqual([true, true, 8]);
  });

  it('does not navigate when nothing changed', () => {
    create().changed({ page: 3, pageSize: 20 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the URL page on the first filters, and goes back to page 1 when a filter changes', () => {
    const status = signal('all');
    create(() => status());
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    status.set('Draft');
    TestBed.tick();
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: null, pageSize: null } }));
  });

  it('brings a URL page past the end back to the last page once the total is known (none while loading)', () => {
    const total = signal(0);
    create(undefined, { total: () => total() });
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    total.set(45);
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    total.set(30);
    TestBed.tick();
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: 2, pageSize: null } }));
  });

  it('ignores filters that settle before ready() — a reload keeps its page while the scope loads', () => {
    const loaded = signal(false);
    const kitchen = signal<string | null>(null);
    create(() => kitchen(), { ready: () => loaded() });
    TestBed.tick();
    kitchen.set('k-1');
    loaded.set(true);
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    kitchen.set('k-2');
    TestBed.tick();
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});

describe('RD2 page size (A3)', () => {
  it('a list opens at 20 rows; 20, 50 and 100 are offered', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(20);
    expect(readPageSize(null, DEFAULT_PAGE_SIZE)).toBe(20);
    expect(readPageSize('50', DEFAULT_PAGE_SIZE)).toBe(50);
  });
});

describe('RD2 FacetQuery (A2)', () => {
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    query = new BehaviorSubject(convertToParamMap({ page: '3', 'f.status': 'Active,Waiting', 'f.priority': 'p1', 'f.empty': '', q: 'x' }));
    navigate = vi.fn(() => Promise.resolve(true));
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { queryParamMap: query.asObservable(), snapshot: { queryParamMap: query.value } } },
      ],
    });
  });

  it('reads f.<group>=a,b into the selection (empty groups dropped)', () => {
    expect(readFacets(query.value)).toEqual({ status: ['Active', 'Waiting'], priority: ['p1'] });
    const f = TestBed.runInInjectionContext(() => new FacetQuery());
    expect(f.selection()).toEqual({ status: ['Active', 'Waiting'], priority: ['p1'] });
  });

  it('writes the whole selection back, removes the old groups and goes to page 1 (URL round trip)', () => {
    const f = TestBed.runInInjectionContext(() => new FacetQuery());
    f.set({ status: ['Suspended'], governorate: ['g1', 'g2'] });
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({
      queryParams: { page: null, 'f.status': 'Suspended', 'f.priority': null, 'f.empty': null, 'f.governorate': 'g1,g2' },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    }));
    query.next(convertToParamMap({ 'f.status': 'Suspended', 'f.governorate': 'g1,g2' }));
    expect(readFacets(query.value)).toEqual({ status: ['Suspended'], governorate: ['g1', 'g2'] });
  });
});

describe('PagingQuery fit mode (BEN-A)', () => {
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigate: ReturnType<typeof vi.fn>;
  const fit = signal<number | null>(null);

  beforeEach(() => {
    fit.set(null);
    query = new BehaviorSubject(convertToParamMap({}));
    navigate = vi.fn(() => Promise.resolve(true));
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { queryParamMap: query.asObservable(), snapshot: { queryParamMap: query.value } } },
      ],
    });
  });

  const create = () => TestBed.runInInjectionContext(() => new PagingQuery(undefined, { fit: () => fit() }));

  it('waits for the measurement, then pages by the rows that fit', () => {
    const p = create();
    expect(p.fitting()).toBe(true);
    expect(p.sizeReady()).toBe(false);
    fit.set(11);
    expect(p.sizeReady()).toBe(true);
    expect(p.pageSize()).toBe(11);
    expect(p.params()).toEqual({ page: '0', pageSize: '11' });
  });

  it('a size picked in the pager is written to the URL and stops fitting', () => {
    fit.set(11);
    const p = create();
    p.changed({ page: 1, pageSize: 50 });
    expect(navigate.mock.calls[0][1].queryParams).toEqual({ page: null, pageSize: 50 });
    query.next(convertToParamMap({ pageSize: '50' }));
    expect(p.fitting()).toBe(false);
    expect(p.pageSize()).toBe(50);
  });

  it('with `maxSize`, any whole number up to it is a size from the URL; a larger one becomes it, anything else fits', () => {
    fit.set(11);
    const max = signal(500);
    const p = TestBed.runInInjectionContext(() => new PagingQuery(undefined, { fit: () => fit(), maxSize: () => max() }));
    const read = (pageSize: string) => {
      query.next(convertToParamMap({ pageSize }));
      return [p.pageSize(), p.fitting()];
    };
    expect(read('35')).toEqual([35, false]);
    expect(read('500')).toEqual([500, false]);
    expect(read('900')).toEqual([500, false]);
    for (const text of ['0', '-3', '2.5', 'x', '']) expect(read(text), text).toEqual([11, true]);
    max.set(200);
    expect(read('500')).toEqual([200, false]);
  });

  it('«ملء الشاشة» drops the size from the URL', () => {
    query.next(convertToParamMap({ pageSize: '50' }));
    const p = create();
    p.changed({ page: 1, pageSize: FIT_PAGE_SIZE });
    expect(navigate.mock.calls[0][1].queryParams).toEqual({ page: null, pageSize: null });
  });
});
