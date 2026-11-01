import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lastPage, PagingQuery, readPage, readPageSize } from './paging-query';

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
    p.changed({ page: 1, pageSize: 50 });
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: null, pageSize: null } }));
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
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: null, pageSize: 20 } }));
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
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ queryParams: { page: 2, pageSize: 20 } }));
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
