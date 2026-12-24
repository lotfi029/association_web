import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuthTokens } from '@core/auth/auth-tokens.model';
import { SessionResets } from '@core/auth/session-resets';
import { TokenStore } from '@core/auth/token-store';
import { PermissionService } from '@core/permissions/permission.service';
import { ToastBus } from '@util/toast-bus';
import { PinStore } from './pin.store';

const URL = '/api/employees/me/preferences';
const pins = (menuPins: readonly string[] = [], createPins: readonly string[] = [], reportPins: readonly string[] = []) => ({ menuPins, createPins, reportPins });

describe('PinStore', () => {
  const user = signal<string | null>('sara');
  let http: HttpTestingController;

  const open = (options: { limit?: number; canOpen?: (id: string) => boolean; startWith?: () => readonly string[] } = {}) =>
    TestBed.inject(PinStore).list('menuPins', { canOpen: () => true, ...options });
  const read = () => http.expectOne({ method: 'GET', url: URL });
  /** The save on its way; `onServer` answers the read that goes before it. */
  const save = (onServer?: ReturnType<typeof pins>, kind = 'menuPins') => {
    if (onServer) read().flush(onServer);
    return http.expectOne({ method: 'PUT', url: `${URL}/${kind}` });
  };

  beforeEach(() => {
    localStorage.clear();
    user.set('sara');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PermissionService, useValue: { employeeId: user } }],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('a pin shows at once and is saved after the ones already there', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    expect(list.ids()).toEqual(['docs', 'kprod']);
    const put = save(pins(['docs']));
    expect(put.request.body).toEqual({ ids: ['docs', 'kprod'] });
    put.flush(pins(['docs', 'kprod']));
    expect(list.ids()).toEqual(['docs', 'kprod']);
  });

  it('unpinning removes the pin at once and saves the rest', () => {
    const list = open();
    read().flush(pins(['docs', 'kprod', 'floan']));
    list.toggle('kprod');
    expect(list.ids()).toEqual(['docs', 'floan']);
    const put = save(pins(['docs', 'kprod', 'floan']));
    expect(put.request.body).toEqual({ ids: ['docs', 'floan'] });
    put.flush(pins(['docs', 'floan']));
    expect(list.ids()).toEqual(['docs', 'floan']);
  });

  for (const kind of ['menuPins', 'createPins', 'reportPins'] as const) {
    it(`${kind}: a pin made on another device since the read is kept by the next save here`, () => {
      const list = TestBed.inject(PinStore).list(kind, { canOpen: () => true });
      const server = (ids: readonly string[]) => ({ ...pins(), [kind]: ids });
      read().flush(server(['docs', 'kprod']));
      list.toggle('floan');
      expect(list.ids()).toEqual(['docs', 'kprod', 'floan']);
      // The other device unpinned «docs» and pinned «emps».
      const put = save(server(['kprod', 'emps']), kind);
      expect(put.request.body).toEqual({ ids: ['kprod', 'emps', 'floan'] });
      put.flush(server(['kprod', 'emps', 'floan']));
      expect(list.ids()).toEqual(['kprod', 'emps', 'floan']);
      list.toggle('kprod');
      expect(save(server(['kprod', 'emps', 'floan', 'fov']), kind).request.body).toEqual({ ids: ['emps', 'floan', 'fov'] });
    });
  }

  it('a list another device filled meanwhile takes no more', () => {
    const list = open({ limit: 2 });
    read().flush(pins(['docs']));
    list.toggle('kprod');
    const put = save(pins(['docs', 'floan']));
    expect(put.request.body).toEqual({ ids: ['docs', 'floan'] });
    put.flush(pins(['docs', 'floan']));
    expect(list.ids()).toEqual(['docs', 'floan']);
  });

  it('a save whose read fails is taken back and says so', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    read().error(new ProgressEvent('error'));
    expect(list.ids()).toEqual(['docs']);
    expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['لم يُحفظ تغيير المثبّتة، فعادت كما كانت.']);
  });

  it('changes made while the list is read again go in the one save', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    list.toggle('floan');
    const put = save(pins(['docs']));
    expect(put.request.body).toEqual({ ids: ['docs', 'kprod', 'floan'] });
    put.flush(pins(['docs', 'kprod', 'floan']));
  });

  it('at its limit a list takes no more, and takes one again after an unpin', () => {
    const list = open({ limit: 2 });
    read().flush(pins(['docs', 'kprod']));
    expect(list.full()).toBe(true);
    list.toggle('floan');
    expect(list.ids()).toEqual(['docs', 'kprod']);
    list.toggle('docs');
    save(pins(['docs', 'kprod'])).flush(pins(['kprod']));
    expect(list.full()).toBe(false);
    list.toggle('floan');
    expect(list.ids()).toEqual(['kprod', 'floan']);
    save(pins(['kprod'])).flush(pins(['kprod', 'floan']));
  });

  it('a pin the person can no longer open is not shown and takes no place, and is there again with the access', () => {
    const allowed = signal<readonly string[]>(['docs', 'floan']);
    const list = open({ limit: 2, canOpen: (id) => allowed().includes(id) });
    read().flush(pins(['kprod', 'docs']));
    expect(list.ids()).toEqual(['docs']);
    expect(list.full()).toBe(false);
    list.toggle('floan');
    expect(list.ids()).toEqual(['docs', 'floan']);
    save(pins(['kprod', 'docs'])).flush(pins(['kprod', 'docs', 'floan']));
    allowed.set(['kprod', 'docs']);
    expect(list.ids()).toEqual(['kprod', 'docs']);
  });

  it('a list with nothing pinned shows what it starts with, and the first change keeps the rest of it in one save', () => {
    const list = open({ limit: 3, startWith: () => ['docs', 'kprod', 'floan'] });
    read().flush(pins());
    expect(list.ids()).toEqual(['docs', 'kprod', 'floan']);
    expect(list.full()).toBe(true);
    list.toggle('kprod');
    expect(list.ids()).toEqual(['docs', 'floan']);
    const put = save(pins());
    expect(put.request.body).toEqual({ ids: ['docs', 'floan'] });
    put.flush(pins(['docs', 'floan']));
    expect(list.ids()).toEqual(['docs', 'floan']);
  });
  it('a list never shows more than its limit', () => {
    const list = open({ limit: 2 });
    read().flush(pins(['kprod', 'docs', 'floan']));
    expect(list.ids()).toEqual(['kprod', 'docs']);
  });

  it('a failed save puts the pin back and says so, with the server\'s own words', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    save(pins(['docs'])).flush({ title: 'Preference.InvalidId', status: 400, detail: 'المعرّف غير صالح.' }, { status: 400, statusText: 'Bad Request' });
    expect(list.ids()).toEqual(['docs']);
    const said = TestBed.inject(ToastBus).messages();
    expect(said.map((m) => [m.kind, m.text])).toEqual([['danger', 'لم يُحفظ تغيير المثبّتة، فعادت كما كانت. المعرّف غير صالح.']]);
  });

  it('a second change waits for the save before it, and is kept when that save fails', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    const first = save(pins(['docs']));
    list.toggle('floan');
    expect(list.ids()).toEqual(['docs', 'kprod', 'floan']);
    http.expectNone(URL); // the second waits
    expect(first.request.body).toEqual({ ids: ['docs', 'kprod'] });
    first.error(new ProgressEvent('error'));
    expect(list.ids()).toEqual(['docs', 'floan']);
    const second = save(pins(['docs']));
    expect(second.request.body).toEqual({ ids: ['docs', 'floan'] });
    second.flush(pins(['docs', 'floan']));
    expect(list.ids()).toEqual(['docs', 'floan']);
    expect(TestBed.inject(ToastBus).messages().map((m) => m.text)).toEqual(['لم يُحفظ تغيير المثبّتة، فعادت كما كانت.']);
  });

  it('a pin made before the read returns shows at once, and is added to what the server has', () => {
    const list = open();
    list.toggle('kprod');
    expect(list.ids()).toEqual(['kprod']);
    read().flush(pins(['docs'])); // no save went out before it
    expect(list.ids()).toEqual(['docs', 'kprod']);
    const put = save();
    expect(put.request.body).toEqual({ ids: ['docs', 'kprod'] });
    put.flush(pins(['docs', 'kprod']));
  });

  it('after a failed read nothing is said; the next pin reads again first, and is put back when that fails too', () => {
    const list = open();
    const said = () => TestBed.inject(ToastBus).messages().length;
    read().error(new ProgressEvent('error'));
    expect(said()).toBe(0);
    list.toggle('kprod');
    read().error(new ProgressEvent('error'));
    expect(list.ids()).toEqual([]);
    expect(said()).toBe(1);
    list.toggle('kprod');
    read().flush(pins(['docs']));
    save().flush(pins(['docs', 'kprod']));
    expect(list.ids()).toEqual(['docs', 'kprod']);
    expect(said()).toBe(1);
  });

  it('the last known pins show before the read returns, and the read corrects them', () => {
    localStorage.setItem('ams.pins.sara', JSON.stringify(pins(['docs'], ['stock-issue'])));
    const list = open();
    expect(list.ids()).toEqual(['docs']);
    read().flush(pins(['floan']));
    expect(list.ids()).toEqual(['floan']);
    list.toggle('kprod');
    expect(JSON.parse(localStorage.getItem('ams.pins.sara')!)).toEqual(pins(['floan'])); // only what the server has
    save(pins(['floan'])).flush(pins(['floan', 'kprod']));
    expect(JSON.parse(localStorage.getItem('ams.pins.sara')!)).toEqual(pins(['floan', 'kprod']));
  });

  it('a damaged copy in the browser is read as no pins', () => {
    localStorage.setItem('ams.pins.sara', JSON.stringify({ menuPins: 'docs', createPins: [1, 'expense'] }));
    const list = open();
    expect(list.ids()).toEqual([]);
    expect(TestBed.inject(PinStore).list('createPins', { canOpen: () => true }).ids()).toEqual(['expense']);
    read().flush(pins());
  });

  it('a change of user clears the pins, drops what was on its way, and reads the next person\'s', () => {
    const list = open();
    read().flush(pins(['docs']));
    list.toggle('kprod');
    const late = save(pins(['docs']));
    user.set(null);
    TestBed.inject(SessionResets).resetAll();
    expect(late.cancelled).toBe(true);
    expect(list.ids()).toEqual([]);
    list.toggle('floan'); // nobody is signed in: nothing to keep it for
    expect(list.ids()).toEqual([]);
    user.set('ali');
    TestBed.inject(SessionResets).resetAll();
    read().flush(pins(['emps']));
    expect(list.ids()).toEqual(['emps']);
  });

  it('a reset for the same person (a master-data write) keeps the pins and reads nothing', () => {
    const list = open();
    read().flush(pins(['docs']));
    TestBed.inject(SessionResets).resetAll();
    expect(list.ids()).toEqual(['docs']);
  });

  it('a person who must change the password first is not asked for yet', () => {
    TestBed.inject(TokenStore).set({ mustChangePassword: true } as AuthTokens);
    expect(open().ids()).toEqual([]);
    http.expectNone(URL);
  });

  describe('the pins this browser kept before the server did', () => {
    const OLD = 'ams.sidebar.pins.sara';
    beforeEach(() => localStorage.setItem(OLD, JSON.stringify(['kprod', 'floan'])));

    it('show at once, are sent when the server has none, and then leave the browser', () => {
      const list = open();
      expect(list.ids()).toEqual(['kprod', 'floan']);
      read().flush(pins());
      expect(list.ids()).toEqual(['kprod', 'floan']);
      const put = save();
      expect(put.request.body).toEqual({ ids: ['kprod', 'floan'] });
      expect(localStorage.getItem(OLD)).not.toBeNull();
      put.flush(pins(['kprod', 'floan']));
      expect(list.ids()).toEqual(['kprod', 'floan']);
      expect(localStorage.getItem(OLD)).toBeNull();
    });

    it('are dropped when the server has some already', () => {
      const list = open();
      read().flush(pins(['docs']));
      expect(list.ids()).toEqual(['docs']);
      expect(localStorage.getItem(OLD)).toBeNull();
    });

    it('stay, with nothing said, when sending them fails; the next pin sends them first', () => {
      const list = open();
      read().flush(pins());
      save().error(new ProgressEvent('error'));
      expect(list.ids()).toEqual(['kprod', 'floan']);
      expect(localStorage.getItem(OLD)).not.toBeNull();
      expect(TestBed.inject(ToastBus).messages()).toEqual([]);
      list.toggle('docs');
      read().flush(pins());
      save().flush(pins(['kprod', 'floan']));
      const put = save();
      expect(put.request.body).toEqual({ ids: ['kprod', 'floan', 'docs'] });
      put.flush(pins(['kprod', 'floan', 'docs']));
    });
  });
});
