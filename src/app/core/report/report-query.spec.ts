import { Component, EnvironmentInjector, createEnvironmentInjector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportQuery, ReportQueryOptions, TYPING_DELAY_MS } from './report-query';

@Component({ template: '' })
class Blank {}

/** Every case reads the resulting address, through the real router. */
describe('ReportQuery', () => {
  let router: Router;
  const report = signal('r1');

  beforeEach(() => {
    report.set('r1');
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', component: Blank }])] });
    router = TestBed.inject(Router);
  });
  afterEach(() => vi.useRealTimers());

  const create = async (url: string, options: Partial<ReportQueryOptions> = {}) => {
    await router.navigateByUrl(url);
    const scope = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const query = runInInjectionContext(
      scope,
      () => new ReportQuery({ report, params: () => ['fundId', 'from', 'accountId', 'text'], ...options }),
    );
    return { query, scope };
  };
  const address = () => router.parseUrl(router.url).queryParams;
  /** Lets the router finish (it only needs microtasks and zero timers). */
  const settle = async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
    else await new Promise((r) => setTimeout(r));
  };
  const defaultFor = (p: string) => (p === 'fundId' ? 'header' : '');

  it('reads f.<param> from the URL, else the default; an explicit empty value stays empty', async () => {
    const { query } = await create('/?f.from=2026-01-01&f.fundId=', {
      defaultFor: (p) => (p === 'fundId' ? 'header' : p === 'from' ? '2026-10-01' : ''),
    });
    expect(query.applied()).toEqual({ fundId: '', from: '2026-01-01', accountId: '', text: '' });
  });

  it('a change shows at once, is written to the address and goes back to page 1', async () => {
    const { query } = await create('/?r=r1&page=3&pageSize=50');
    query.set('accountId', 'a1');
    expect(query.values()['accountId']).toBe('a1');
    await settle();
    expect(address()).toEqual({ r: 'r1', pageSize: '50', 'f.accountId': 'a1' });
    expect(query.applied()['accountId']).toBe('a1');
  });

  it('two quick changes both reach the address', async () => {
    const { query } = await create('/?page=2');
    query.set('accountId', 'a1');
    query.set('from', '2026-01-01');
    expect(query.values()).toMatchObject({ accountId: 'a1', from: '2026-01-01' });
    await settle();
    expect(address()).toEqual({ 'f.accountId': 'a1', 'f.from': '2026-01-01' });
  });

  it('a page turn right after a change does not lose the change', async () => {
    const { query } = await create('/');
    query.set('accountId', 'a1');
    query.changePage({ page: 2, pageSize: 20 });
    await settle();
    expect(address()).toEqual({ 'f.accountId': 'a1' });
  });

  it('a change writes the defaults in force too, so the copied link opens the same view', async () => {
    const { query } = await create('/', { defaultFor });
    query.set('accountId', 'a1');
    await settle();
    expect(address()).toEqual({ 'f.fundId': 'header', 'f.accountId': 'a1' });
    expect(query.setParams()).toEqual(['accountId']);
  });

  it('emptying a filter that has a default is written explicitly and counts as set', async () => {
    const { query } = await create('/', { defaultFor });
    expect(query.setParams()).toEqual([]);
    query.set('fundId', null);
    await settle();
    expect(address()).toEqual({ 'f.fundId': '' });
    expect(query.setParams()).toEqual(['fundId']);
  });

  it('a value equal to its default is not set', async () => {
    const { query } = await create('/?f.fundId=header', { defaultFor });
    expect(query.setParams()).toEqual([]);
  });

  it('reset removes every filter and the page, back to the defaults, and keeps the rest of the address', async () => {
    const { query } = await create('/?r=r1&page=4&f.fundId=F2&f.accountId=a1', { defaultFor });
    query.reset();
    expect(query.values()).toMatchObject({ fundId: 'header', accountId: '' });
    await settle();
    expect(address()).toEqual({ r: 'r1' });
    expect(query.setParams()).toEqual([]);
  });

  it('a change right after a reset does not bring the old filters back', async () => {
    const { query } = await create('/?f.fundId=F2&f.from=2026-01-01');
    query.reset();
    query.set('accountId', 'a1');
    await settle();
    expect(address()).toEqual({ 'f.accountId': 'a1' });
  });

  it('a linked filter is cleared with its parent (a new fund clears the account)', async () => {
    const { query } = await create('/?f.fundId=F1&f.accountId=a1', { linked: { fundId: ['accountId', 'notHere'] } });
    query.set('fundId', 'F2');
    expect(query.values()['accountId']).toBe('');
    await settle();
    expect(address()).toEqual({ 'f.fundId': 'F2' });
  });

  it('typing is written once, after the last key', async () => {
    const { query } = await create('/');
    vi.useFakeTimers();
    for (const text of ['ع', 'عد', 'عدس']) {
      query.type('text', text);
      expect(query.values()['text']).toBe(text);
      await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS - 50);
      expect(address()).toEqual({});
    }
    await vi.advanceTimersByTimeAsync(50);
    expect(address()).toEqual({ 'f.text': 'عدس' });
  });

  it('another filter chosen while typing takes the typed value with it', async () => {
    const { query } = await create('/');
    vi.useFakeTimers();
    query.type('text', 'عدس');
    query.set('accountId', 'a1');
    await settle();
    expect(address()).toEqual({ 'f.text': 'عدس', 'f.accountId': 'a1' });
  });

  it('flush writes a typed value without waiting', async () => {
    const { query } = await create('/');
    vi.useFakeTimers();
    query.type('text', 'عدس');
    query.flush();
    await settle();
    expect(address()).toEqual({ 'f.text': 'عدس' });
  });

  it('a typed value never lands on another report, even one with the same filters', async () => {
    const { query } = await create('/?r=r1');
    vi.useFakeTimers();
    query.type('text', 'عدس');
    report.set('r2');
    await router.navigateByUrl('/?r=r2');
    expect(query.values()['text']).toBe('');
    await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS * 3);
    expect(address()).toEqual({ r: 'r2' });
  });

  it('a typed value is dropped when the page closes', async () => {
    const { query, scope } = await create('/');
    vi.useFakeTimers();
    query.type('text', 'عدس');
    scope.destroy();
    query.flush();
    await vi.advanceTimersByTimeAsync(TYPING_DELAY_MS * 3);
    expect(address()).toEqual({});
  });

  it('[V8] maps the old bare finance names to f.<param> once, keeping their values', async () => {
    await create('/?m=finance&r=fund&fundId=F1&from=2026-01-01&page=2', { legacy: true });
    TestBed.tick();
    await settle();
    expect(address()).toEqual({ m: 'finance', r: 'fund', page: '2', 'f.fundId': 'F1', 'f.from': '2026-01-01' });
  });

  it('without legacy, a bare name is ignored', async () => {
    const { query } = await create('/?fundId=F1');
    TestBed.tick();
    await settle();
    expect(address()).toEqual({ fundId: 'F1' });
    expect(query.applied()['fundId']).toBe('');
  });

  describe('a default that depends on the person or the day', () => {
    const varies = (p: string) => p === 'fundId' || p === 'from';

    it('is named in the address by any change, even while it is empty for this person', async () => {
      const { query } = await create('/', { varies, defaultFor: (p) => (p === 'from' ? '2026-12-01' : '') });
      query.set('accountId', 'a1');
      await settle();
      expect(address()).toEqual({ 'f.fundId': '', 'f.from': '2026-12-01', 'f.accountId': 'a1' });
    });

    it('is named by a change made right after a reset too, and a reset alone still leaves nothing', async () => {
      const { query } = await create('/?f.fundId=F2&f.text=x', { varies, defaultFor });
      query.reset();
      query.set('accountId', 'a1');
      await settle();
      expect(address()).toEqual({ 'f.fundId': 'header', 'f.from': '', 'f.accountId': 'a1' });
      query.reset();
      await settle();
      expect(address()).toEqual({});
    });

    it('is left out while it is not known yet, unless the user chose it', async () => {
      const { query } = await create('/', { varies, defaultFor: (p) => (p === 'fundId' ? null : '') });
      query.set('accountId', 'a1');
      await settle();
      expect(address()).toEqual({ 'f.from': '', 'f.accountId': 'a1' });
      expect(new URL(query.link()).searchParams.has('f.fundId')).toBe(false);
      query.set('fundId', '');
      await settle();
      expect(address()['f.fundId']).toBe('');
    });
  });

  describe('link()', () => {
    const params = (url: string) => Object.fromEntries(new URL(url).searchParams);

    it('names every filter, defaults and empty values included, and keeps the rest of the address', async () => {
      const { query } = await create('/reports?m=finance&r=r1&page=3&f.text=عدس', { defaultFor });
      expect(params(query.link())).toEqual({
        m: 'finance', r: 'r1', page: '3', 'f.text': 'عدس', 'f.fundId': 'header', 'f.from': '', 'f.accountId': '',
      });
      expect(new URL(query.link()).origin).toBe(location.origin);
      expect(new URL(query.link()).pathname).toBe('/reports');
      expect(address()['f.fundId']).toBeUndefined();
    });

    it('opens the same view for a colleague whose defaults differ', async () => {
      const mine = await create('/', { defaultFor: () => '' });
      const url = new URL(mine.query.link());
      const theirs = await create(url.pathname + url.search, { defaultFor });
      expect(theirs.query.applied()).toEqual(mine.query.applied());
    });

    it('takes a change still on its way with it, from page 1', async () => {
      const { query } = await create('/?page=3');
      query.type('text', 'عدس');
      expect(params(query.link())).toEqual({ 'f.text': 'عدس', 'f.fundId': '', 'f.from': '', 'f.accountId': '' });
    });
  });

  describe('rows per page', () => {
    it('follows the window until a size is chosen: not ready before the measure, and never named in the address', async () => {
      const { query } = await create('/');
      expect([query.sizeReady(), query.fitting(), query.fitSize()]).toEqual([false, true, null]);
      query.fit(11);
      expect([query.sizeReady(), query.pageSize()]).toEqual([true, 11]);
      query.fit(7);
      expect(query.pageSize()).toBe(7);
      query.changePage({ page: 2, pageSize: 0 });
      await settle();
      expect(address()).toEqual({ page: '2' });
    });

    it('a chosen size is in the address, needs no measure and outlives a filter change, which goes back to page 1', async () => {
      const { query } = await create('/?page=3&pageSize=35');
      expect([query.sizeReady(), query.fitting(), query.pageSize()]).toEqual([true, false, 35]);
      query.set('accountId', 'a1');
      await settle();
      expect(address()).toEqual({ pageSize: '35', 'f.accountId': 'a1' });
      query.changePage({ page: 1, pageSize: 0 });
      await settle();
      expect(address()).toEqual({ 'f.accountId': 'a1' });
    });

    it('is at most 500, or the report\'s own maximum', async () => {
      const { query } = await create('/?pageSize=900', { maxPageSize: () => (report() === 'r2' ? 200 : undefined) });
      expect([query.maxPageSize(), query.pageSize()]).toEqual([500, 500]);
      report.set('r2');
      expect([query.maxPageSize(), query.pageSize()]).toEqual([200, 200]);
    });

    it('the copied link of a later page names the size, since another window would hold other rows', async () => {
      const { query } = await create('/?page=3');
      query.fit(11);
      expect(new URL(query.link()).searchParams.get('pageSize')).toBe('11');
      query.changePage({ page: 1, pageSize: 0 });
      await settle();
      expect(new URL(query.link()).searchParams.has('pageSize')).toBe(false);
    });
  });

  it('sends the wire page in the endpoint base', async () => {
    const { query } = await create('/?page=2&pageSize=20');
    expect(query.wirePage()).toEqual({ page: '1', pageSize: '20' });
  });

  describe('the sort', () => {
    it('is written to the address and goes back to page 1; the same title again reverses it', async () => {
      const { query } = await create('/?r=r1&page=3&f.from=2026-01-01');
      expect(query.sort()).toBeNull();
      query.sortBy(0, 'amount');
      expect(query.sort()).toEqual({ table: 0, key: 'amount', descending: false });
      await settle();
      expect(address()).toEqual({ r: 'r1', 'f.from': '2026-01-01', sort: 'amount' });
      query.sortBy(0, 'amount');
      await settle();
      expect(address()['sort']).toBe('-amount');
      expect(query.sort()).toEqual({ table: 0, key: 'amount', descending: true });
      query.sortBy(0, 'amount');
      await settle();
      expect(address()['sort']).toBe('amount');
    });

    it('names the table when it is not the first, and starts upwards on another one', async () => {
      const { query } = await create('/?sort=-2.name');
      expect(query.sort()).toEqual({ table: 1, key: 'name', descending: true });
      query.sortBy(2, 'name');
      await settle();
      expect(address()).toEqual({ sort: '3.name' });
    });

    it('an address that names no sort it can read has none', async () => {
      for (const text of ['', '-', '0.name', 'a b', '2.']) {
        const { query, scope } = await create(`/?sort=${encodeURIComponent(text)}`);
        expect(query.sort(), text).toBeNull();
        scope.destroy();
      }
    });

    it('does not lose a filter still on its way, nor is lost to one', async () => {
      const { query } = await create('/?page=2');
      query.set('accountId', 'a1');
      query.sortBy(0, 'amount');
      query.set('from', '2026-01-01');
      await settle();
      expect(address()).toEqual({ 'f.accountId': 'a1', 'f.from': '2026-01-01', sort: 'amount' });
    });

    it('does not ask for the report again: the filters are the same ones', async () => {
      const { query } = await create('/?f.from=2026-01-01');
      const before = query.applied();
      query.sortBy(0, 'amount');
      await settle();
      expect(query.applied()).toBe(before);
    });

    it('stays when the filters are cleared', async () => {
      const { query } = await create('/?f.from=2026-01-01&sort=-amount');
      query.reset();
      await settle();
      expect(address()).toEqual({ sort: '-amount' });
    });
  });

  describe('the sort the server does', () => {
    const sortKeys = () => (report() === 'r1' ? ['name', 'amount'] : report() === 'r2' ? ['date'] : undefined);

    it('is sent as the address names it, by a column the report sorts by', async () => {
      const { query } = await create('/?sort=-amount', { sortKeys });
      expect(query.sortKeys()).toEqual(['name', 'amount']);
      expect(query.wireSort()).toEqual({ sort: '-amount' });
      report.set('r2');
      expect(query.wireSort()).toEqual({});
    });

    it('is not sent for a column the report does not know, another table, or an address that names none', async () => {
      for (const text of ['gone', '-gone', '2.amount', '-', '']) {
        const { query, scope } = await create(`/?sort=${text}`, { sortKeys });
        expect(query.wireSort(), text).toEqual({});
        scope.destroy();
      }
    });

    it('is never sent for a report that does not say the server sorts it', async () => {
      const { query } = await create('/?sort=amount');
      expect(query.sortKeys()).toBeNull();
      expect(query.wireSort()).toEqual({});
    });

    it('changes together with the page, so one press is one request', async () => {
      const { query } = await create('/?page=3&pageSize=20&sort=name', { sortKeys });
      query.sortBy(0, 'amount');
      expect(query.sort()?.key).toBe('amount');
      expect([query.wireSort(), query.page()]).toEqual([{ sort: 'name' }, 3]);
      await settle();
      expect([query.wireSort(), query.page()]).toEqual([{ sort: 'amount' }, 1]);
    });
  });
});
