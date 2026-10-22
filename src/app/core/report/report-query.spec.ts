import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Params, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportQuery, ReportQueryOptions } from './report-query';

describe('ReportQuery', () => {
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigate: ReturnType<typeof vi.fn>;

  const start = (params: Params) => {
    query = new BehaviorSubject(convertToParamMap(params));
    navigate = vi.fn(() => Promise.resolve(true));
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { navigate } },
        { provide: ActivatedRoute, useValue: { queryParamMap: query.asObservable(), snapshot: { queryParamMap: query.value } } },
      ],
    });
  };
  const create = (options: Partial<ReportQueryOptions> = {}) =>
    TestBed.runInInjectionContext(() => new ReportQuery({ params: () => ['fundId', 'from', 'kitchenId', 'seasonId'], ...options }));
  const lastQuery = () => navigate.mock.lastCall?.[1].queryParams as Params;

  beforeEach(() => TestBed.resetTestingModule());

  it('reads f.<param> from the URL, else the default; an explicit empty value stays empty', () => {
    start({ 'f.from': '2026-01-01', 'f.fundId': '' });
    const q = create({ defaultFor: (p) => (p === 'fundId' ? 'header' : p === 'from' ? '2026-10-01' : '') });
    expect(q.applied()).toEqual({ fundId: '', from: '2026-01-01', kitchenId: '', seasonId: '' });
  });

  it('keeps an edit pending until «تطبيق», then writes every filter and goes back to page 1', () => {
    start({ page: '3' });
    const q = create({ defaultFor: (p) => (p === 'fundId' ? 'header' : '') });
    q.set('kitchenId', 'k1');
    expect(q.dirty()).toBe(true);
    expect(q.values()['kitchenId']).toBe('k1');
    expect(q.applied()['kitchenId']).toBe('');
    expect(navigate).not.toHaveBeenCalled();
    q.set('fundId', null);
    q.apply();
    expect(lastQuery()).toEqual({ page: null, 'f.fundId': '', 'f.from': null, 'f.kitchenId': 'k1', 'f.seasonId': null });
    expect(q.dirty()).toBe(false);
  });

  it('an edit back to the applied value is not a change', () => {
    start({ 'f.kitchenId': 'k1' });
    const q = create();
    q.set('kitchenId', 'k2');
    q.set('kitchenId', 'k1');
    expect(q.dirty()).toBe(false);
  });

  it('a linked key is cleared with its parent (a new kitchen clears the season)', () => {
    start({ 'f.kitchenId': 'k1', 'f.seasonId': 's1' });
    const q = create({ linked: { kitchenId: ['seasonId'] } });
    q.set('kitchenId', 'k2');
    expect(q.values()['seasonId']).toBe('');
    q.clear('kitchenId');
    expect(lastQuery()).toEqual({ page: null, 'f.kitchenId': null, 'f.seasonId': null });
  });

  it('a chip ✕ applies that filter at once and keeps the other pending edits', () => {
    start({ 'f.from': '2026-01-01' });
    const q = create({ defaultFor: (p) => (p === 'fundId' ? 'header' : '') });
    q.set('kitchenId', 'k1');
    q.clear('fundId');
    expect(lastQuery()).toEqual({ page: null, 'f.fundId': '' });
    expect(q.values()['kitchenId']).toBe('k1');
  });

  it('[V8] maps the old bare finance names to f.<param> once, keeping their values', () => {
    start({ m: 'finance', r: 'fund', fundId: 'F1', from: '2026-01-01', page: '2' });
    create({ legacy: true });
    TestBed.tick();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(lastQuery()).toEqual({ fundId: null, 'f.fundId': 'F1', from: null, 'f.from': '2026-01-01' });
  });

  it('without legacy, a bare name is ignored', () => {
    start({ fundId: 'F1' });
    const q = create();
    TestBed.tick();
    expect(navigate).not.toHaveBeenCalled();
    expect(q.applied()['fundId']).toBe('');
  });

  it('sends the wire page in the endpoint base', () => {
    start({ page: '2', pageSize: '20' });
    expect(create().wirePage()).toEqual({ page: '1', pageSize: '20' });
  });
});
