import type { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentsListPage } from '../documents/list/documents-list';
import { LendingUnitsTab } from '../lending/units-tab';
import { itemsWorld, type ItemsWorld, screen, STOREKEEPER, words } from './item.fixture';

/** The lists an item's counts open (association_docs#235), at the address the count has. */
describe('a list opened from an item is filtered to it', () => {
  let world: ItemsWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;

  beforeEach(() => {
    screen();
    world = itemsWorld();
  });
  afterEach(() => TestBed.resetTestingModule());

  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(page: Type<unknown>, query: string): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'x', component: page }]), ...world.providers(STOREKEEPER)] });
    harness = await RouterTestingHarness.create(`/x${query}`);
    await settle();
  }

  it('the documents, with the item named and one press to see them all again', async () => {
    await open(DocumentsListPage, '?tab=si&itemId=rice');
    const asked = () => world.asked('GET /api/inventory/stock-issues').at(-1)!.params.get('itemId');
    expect(asked()).toBe('rice');
    const chip = root().querySelector('[data-testid="facet-chips"] .ams-chip')!;
    expect(words(chip)).toContain('الصنف');
    expect(words(chip)).toContain('أرز مصري');
    chip.querySelector('button')!.click();
    await settle();
    expect(asked()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/x?tab=si&list=all'); // the list on screen («الكل») stays when a filter goes
  });

  it('the devices, also those of an item that is stopped', async () => {
    await open(LendingUnitsTab, '?tab=units&productId=drill');
    expect(world.asked('GET /api/inventory/lendable-units').at(-1)!.params.get('productId')).toBe('drill');
    expect(words(root())).toContain('أجهزة مثقاب كهربائي فقط');
    root().querySelector<HTMLElement>('[data-testid="filters-open"]')!.click();
    await settle();
    const picked = [...document.querySelectorAll('select')].map((s) => words(s.selectedOptions[0]));
    expect(picked).toContain('مثقاب كهربائي');
  });
});
