import { describe, expect, it } from 'vitest';
import { waitingWork } from '@core/nav/waiting-work';
import { cardWork } from './card-work';

/** What waits in the inventory, as the menu counts it. */
const inventory = (counts: Readonly<Record<string, number>>) => waitingWork(() => true, (key) => counts[key] ?? null).filter((w) => w.group.id === 'inv');
const shown = (counts: Readonly<Record<string, number>>) => {
  const { top, more } = cardWork(inventory(counts));
  return { top: top.map((w) => `${w.key} ${w.count}`), more };
};

describe('cardWork: which kinds of work a card shows', () => {
  it('shows the two largest, the larger first, and counts the kinds beyond them', () => {
    expect(shown({ trDoc: 2, dSa: 9, openPo: 5 })).toEqual({ top: ['dSa 9', 'openPo 5'], more: 1 });
    expect(shown({ dDoc: 20, dSa: 9, trDoc: 2, openPo: 5 })).toEqual({ top: ['dDoc 11', 'dSa 9'], more: 2 });
  });

  it('shows everything when there are two kinds or fewer', () => {
    expect(shown({ trDoc: 2, openPo: 5 })).toEqual({ top: ['openPo 5', 'trDoc 2'], more: 0 });
    expect(shown({ trDoc: 2 })).toEqual({ top: ['trDoc 2'], more: 0 });
    expect(shown({})).toEqual({ top: [], more: 0 });
  });

  it('counts the kinds a small window hides too, and never fewer than it shows', () => {
    const rows = inventory({ trDoc: 2, dSa: 9, openPo: 5 });
    expect([null, 3, 2, 1].map((fits) => cardWork(rows, fits).more)).toEqual([1, 1, 1, 2]);
    expect(cardWork(inventory({ trDoc: 2 }), 1).more).toBe(0);
  });

  it('keeps the order of the menu between equal counts', () => {
    expect(shown({ openPo: 3, trDoc: 3, dSa: 3 })).toEqual({ top: ['trDoc 3', 'dSa 3'], more: 1 });
  });
});