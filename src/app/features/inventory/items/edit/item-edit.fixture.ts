import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { type ItemsWorld, words } from '../item.fixture';
import { ItemsListPage } from '../list/items-list';
import { ItemPage } from '../page/item-page';

@Component({ template: '' })
class Elsewhere {}

/** The items list and an item's page as a person uses them, for the specs of the windows that change an item. */
export function itemsScreen(world: ItemsWorld) {
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const at = (id: string): HTMLElement | null => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const labels = (within: ParentNode): HTMLLabelElement[] => [...within.querySelectorAll('label')];
  const field = (label: string, within: ParentNode = root()): HTMLInputElement => {
    const l = labels(within).find((x) => words(x) === label);
    if (!l) throw new Error(`no field «${label}» in ${labels(within).map(words).join(' | ')}`);
    return l.htmlFor ? root().querySelector<HTMLInputElement>(`[id="${l.htmlFor}"]`)! : l.querySelector('input')!;
  };
  return {
    root,
    at,
    settle,
    field,
    open: async (held: readonly string[], address: string): Promise<void> => {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([{ path: 'inventory/items', component: ItemsListPage }, { path: 'inventory/items/:id', component: ItemPage }, { path: '**', component: Elsewhere }]),
          ...world.providers(held),
        ],
      });
      harness = await RouterTestingHarness.create(`/inventory/items${address}`);
      await settle();
    },
    url: (): string => decodeURIComponent(TestBed.inject(Router).url),
    buttons: (within: ParentNode = root()): string[] => [...within.querySelectorAll('button')].map(words),
    press: async (text: string, within: ParentNode = root()): Promise<void> => {
      const seen = [...within.querySelectorAll<HTMLElement>('button, a')];
      const button = seen.find((b) => words(b) === text);
      if (!button) throw new Error(`no button «${text}» in ${seen.map(words).join(' | ')}`);
      button.click();
      await settle();
    },
    /** Types in a field, or picks in a list, by its label. */
    fill: async (label: string, value: string, within: ParentNode = root()): Promise<void> => {
      const input = field(label, within);
      input.value = value;
      input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input'));
      await settle();
    },
    /** Presses a choice or a checkbox by how what is written on it starts. */
    tick: async (text: string, within: ParentNode = root()): Promise<void> => {
      const seen = labels(within);
      const l = seen.find((x) => x.querySelector('strong') ? words(x.querySelector('strong')) === text : words(x).startsWith(text));
      if (!l) throw new Error(`no choice «${text}» in ${seen.map(words).join(' | ')}`);
      l.querySelector('input')!.click();
      await settle();
    },
    /** What stands under a field, in red. */
    errorOf: (label: string, within: ParentNode = root()): string => words(field(label, within).closest('.ams-fgroup')?.querySelector('.ams-fgroup__error')),
    /** The names of the fields and of the groups of choices of a window, from top to bottom. */
    asks: (within: ParentNode): string[] => [...within.querySelectorAll('.ams-fgroup > label, legend, [role="radiogroup"]')].map((e) => e.getAttribute('aria-label') ?? words(e)),
  };
}
export type ItemsScreen = ReturnType<typeof itemsScreen>;
