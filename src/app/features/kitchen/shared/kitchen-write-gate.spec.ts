import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ActiveSeasonStore, type ActiveSeasonRef } from '@data/reference/active-season.store';
import { ScopeStore } from '@data/reference/scope.store';
import { KitchenWriteGate } from './kitchen-write-gate';

function gate(kitchens: { id: string; isActive: boolean }[], seasons: Record<string, ActiveSeasonRef | null | undefined>, header: string | null) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: ScopeStore, useValue: { selectedKitchenId: signal(header), kitchenScope: signal({ kitchens }) } },
      {
        provide: ActiveSeasonStore,
        useValue: { selected: signal(header ? seasons[header] : undefined), of: (id: string) => seasons[id] },
      },
    ],
  });
  return TestBed.inject(KitchenWriteGate);
}

const season = (kitchenId: string): ActiveSeasonRef => ({ id: 's', nameAr: 'م', kitchenId, endDate: '2026-12-31' });

describe('KitchenWriteGate.canCreateFor (KXW-2, K1)', () => {
  it("follows the document's kitchen, not the header", () => {
    // header on a kitchen with no season; the order's kitchen has one
    const g = gate([{ id: 'a', isActive: true }, { id: 'b', isActive: true }], { a: null, b: season('b') }, 'a');
    expect(g.canCreate()).toBe(false);
    expect(g.canCreateFor('b')).toBe(true);
    expect(g.canCreateFor('a')).toBe(false);
  });

  it('works with «كل المطابخ» in the header', () => {
    const g = gate([{ id: 'b', isActive: true }], { b: season('b'), c: null }, null);
    expect(g.canCreateFor('b')).toBe(true);
    expect(g.canCreateFor('c')).toBe(false);
  });

  it('is false for an inactive kitchen, and on when nothing is known', () => {
    const g = gate([{ id: 'x', isActive: false }], { x: season('x') }, null);
    expect(g.canCreateFor('x')).toBe(false);
    expect(g.canCreateFor('unknown')).toBe(true); // seasons not loaded / not readable → the server decides
    expect(g.canCreateFor(null)).toBe(true);
  });
});
