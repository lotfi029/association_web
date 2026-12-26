import { describe, expect, it } from 'vitest';
import { LoanPress, type LoanPressCalls } from './loan-press';

/** A server of loans: `breaks` refuses a call before it acts, `loses` acts and loses only the answer. */
function world() {
  const log: string[] = [];
  const server = { loans: 0, drafts: 0, posted: 0, status: 'Draft' };
  const breaks = new Set<string>();
  const loses = new Set<string>();
  const call = async (name: string, act: () => void): Promise<void> => {
    log.push(name);
    await Promise.resolve();
    if (breaks.delete(name)) throw new Error('refused');
    act();
    if (loses.delete(name)) throw new Error('lost');
  };
  const only = (status: string): void => {
    if (server.status !== status) throw new Error('refused');
  };
  const calls: LoanPressCalls = {
    register: async () => {
      await call('register', () => {
        server.loans += 1;
      });
      return 'l1';
    },
    find: async () => {
      await call('find', () => undefined);
      return server.loans ? 'l1' : null;
    },
    payNow: () =>
      call('pay', () => {
        only('Draft');
        server.posted += 1;
        server.status = 'Active';
      }),
    keepPayout: () =>
      call('keep', () => {
        only('Draft');
        server.drafts += 1;
        server.status = 'PayoutPending';
      }),
    postPayout: () =>
      call('post', () => {
        only('PayoutPending');
        server.posted += 1;
        server.status = 'Active';
      }),
    status: async () => {
      await call('status', () => undefined);
      return server.status;
    },
    unanswered: (e) => (e as Error).message === 'lost',
  };
  const press = new LoanPress(calls);
  const go = (more: Partial<Parameters<LoanPress['press']>[0]> = {}) => press.press({ pay: true, keep: true, fields: 'v1', ...more });
  const took = (): string => log.splice(0).join(' ');
  return { press, server, breaks, loses, go, took };
}

/** «تسجيل وصرف»: one loan and one payout, whatever fails on the way. */
describe('LoanPress', () => {
  it('registers, then pays out at once', async () => {
    const w = world();
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server]).toEqual(['register pay', { loans: 1, drafts: 0, posted: 1, status: 'Active' }]);
  });

  it('«حفظ بلا صرف» leaves the payout waiting when an account is chosen, else only registers', async () => {
    const w = world();
    expect(await w.go({ pay: false })).toEqual({ kind: 'waiting', id: 'l1' });
    expect([w.took(), w.server.drafts, w.server.posted]).toEqual(['register keep', 1, 0]);
    const bare = world();
    expect(await bare.go({ pay: false, keep: false })).toEqual({ kind: 'registered', id: 'l1', earlier: false });
    expect(bare.took()).toBe('register');
  });

  it('a refused registration leaves nothing, and the next press starts again', async () => {
    const w = world();
    w.breaks.add('register');
    expect(await w.go()).toMatchObject({ kind: 'failed', unsure: false });
    expect([w.press.id(), w.took()]).toEqual([null, 'register']);
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.loans]).toEqual(['register pay', 1]);
  });

  it('a refused payout keeps the one loan with one waiting payout; the next press posts it', async () => {
    const w = world();
    w.breaks.add('pay');
    expect(await w.go()).toMatchObject({ kind: 'refused', id: 'l1', waiting: true, unsure: false });
    expect([w.took(), w.server]).toEqual(['register pay status keep', { loans: 1, drafts: 1, posted: 0, status: 'PayoutPending' }]);
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server]).toEqual(['status post', { loans: 1, drafts: 1, posted: 1, status: 'Active' }]);
  });

  it('a waiting payout that is refused again stays the one that waits', async () => {
    const w = world();
    w.breaks.add('pay');
    await w.go();
    w.took();
    w.breaks.add('post');
    expect(await w.go()).toMatchObject({ kind: 'refused', waiting: true });
    expect([w.took(), w.server.drafts, w.server.loans]).toEqual(['status post status', 1, 1]);
  });

  it('when the waiting payout cannot be kept either, the loan stays registered; the next press pays', async () => {
    const w = world();
    w.breaks.add('pay').add('keep');
    expect(await w.go()).toMatchObject({ kind: 'refused', id: 'l1', waiting: false, unsure: false });
    expect(w.took()).toBe('register pay status keep');
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.loans, w.server.posted]).toEqual(['status pay', 1, 1]);
  });

  it('a waiting payout kept with a lost answer is still the one that waits', async () => {
    const w = world();
    w.breaks.add('pay');
    w.loses.add('keep');
    await w.go();
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.drafts, w.server.posted]).toEqual(['register pay status keep status post', 1, 1]);
  });

  it('«حفظ بلا صرف» whose draft is refused says so, and the next press only keeps it', async () => {
    const w = world();
    w.breaks.add('keep');
    expect(await w.go({ pay: false })).toMatchObject({ kind: 'refused', waiting: false });
    expect(await w.go({ pay: false })).toEqual({ kind: 'waiting', id: 'l1' });
    expect([w.took(), w.server.loans, w.server.drafts]).toEqual(['register keep status status keep', 1, 1]);
  });

  it('a payout whose answer is lost is read: paid is paid, and never paid twice', async () => {
    const w = world();
    w.loses.add('pay');
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.posted, w.server.drafts]).toEqual(['register pay status', 1, 0]);
  });

  it('when the reading fails too it says so, keeps nothing, and the next press reads first', async () => {
    const w = world();
    w.loses.add('pay');
    w.breaks.add('status');
    expect(await w.go()).toMatchObject({ kind: 'refused', id: 'l1', unsure: true });
    expect(w.took()).toBe('register pay status');
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.posted]).toEqual(['status', 1]);
  });

  it('a registration whose answer is lost is looked for, not made again', async () => {
    const w = world();
    w.loses.add('register');
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.loans, w.server.posted]).toEqual(['register find pay', 1, 1]);
  });

  it('… and when it cannot be looked for, the next press looks before it registers', async () => {
    const w = world();
    w.loses.add('register');
    w.breaks.add('find');
    expect(await w.go()).toMatchObject({ kind: 'failed', unsure: true });
    w.breaks.add('find');
    expect(await w.go()).toMatchObject({ kind: 'failed', unsure: true });
    expect(w.took()).toBe('register find find');
    expect(await w.go()).toEqual({ kind: 'paid', id: 'l1' });
    expect([w.took(), w.server.loans]).toEqual(['find pay', 1]);
  });

  it('a loan found with other terms than the form has now is never paid by itself', async () => {
    const w = world();
    w.loses.add('register');
    w.breaks.add('find');
    await w.go();
    w.took();
    expect(await w.go({ fields: 'v2' })).toEqual({ kind: 'registered', id: 'l1', earlier: true });
    expect([w.took(), w.server.loans, w.server.posted]).toEqual(['find', 1, 0]);
  });

  it('a second press while one runs does nothing', async () => {
    const w = world();
    const [first, second] = await Promise.all([w.go(), w.go()]);
    expect([first?.kind, second]).toEqual(['paid', null]);
    expect([w.took(), w.press.running(), w.server.loans]).toEqual(['register pay', false, 1]);
  });
});
