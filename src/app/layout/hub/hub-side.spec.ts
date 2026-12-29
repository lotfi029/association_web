import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { HubSide, HubSideGroup } from './hub-side';

const GROUPS: readonly HubSideGroup[] = [
  {
    label: '',
    items: [
      { id: 'gov', label: 'المحافظات', tabId: 'gov', query: {}, link: { path: '/beneficiaries/settings/gov', query: null } },
      { id: 'ct', label: 'أنواع الحالات', tabId: 'ct', query: { s: 'ct' } },
      { id: 'r1:r1', label: 'تقرير الإنتاج', tabId: 'r1', query: {}, report: 'r1', link: { path: '/kitchen/production', query: null } },
    ],
  },
];

@Component({ imports: [HubSide], template: `<app-hub-side [groups]="groups" active="gov" />` })
class Host {
  readonly groups = GROUPS;
}

describe('app-hub-side', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('a section shown as a link carries the proofs hooks like a button (data-side-tab, data-tab-id)', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const tabs = [...el.querySelectorAll('[data-side-tab][data-tab-id]')].map((e) => [e.tagName, e.getAttribute('data-tab-id')]);
    expect(tabs).toEqual([
      ['A', 'gov'],
      ['BUTTON', 'ct'],
    ]);
    const report = el.querySelector('[data-report="r1"]')!;
    expect(report.hasAttribute('data-tab-id')).toBe(false);
    expect(report.hasAttribute('data-side-tab')).toBe(false);
  });

  it('folded: one button that names the open section and opens the list, search and all; a choice or Escape closes it', () => {
    @Component({ imports: [HubSide], template: `<app-hub-side [groups]="groups" active="gov" [searchable]="true" [folds]="true" [folded]="true" (picked)="picked = $event.id" />` })
    class Folded {
      readonly groups = GROUPS;
      picked = '';
    }
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Folded);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = el.querySelector<HTMLButtonElement>('[data-testid="side-fold"]')!;
    const press = (target: HTMLElement) => (target.click(), fixture.detectChanges());
    expect(button.textContent!.replace(/\s+/g, ' ').trim()).toBe('القسمالمحافظات');
    expect(el.querySelector('nav, select')).toBeNull();
    press(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('nav input[type="search"]')).not.toBeNull();
    press(el.querySelector<HTMLElement>('[data-tab-id="ct"]')!);
    expect(fixture.componentInstance.picked).toBe('ct');
    expect(el.querySelector('nav')).toBeNull();
    press(button);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('nav')).toBeNull();
  });

  it('the search finds a section by its name or by a value inside it, and shows that value under the name', () => {
    @Component({ imports: [HubSide], template: `<app-hub-side [groups]="groups" [searchable]="true" (searchFocused)="asked = asked + 1" />` })
    class Searchable {
      asked = 0;
      readonly groups: readonly HubSideGroup[] = [
        {
          label: '',
          items: [
            { id: 'exp', label: 'أنواع المصروفات', tabId: 'exp', query: { s: 'exp' }, keywords: ['إيجار', 'علاج'] },
            { id: 'doc', label: 'أنواع المستندات', tabId: 'doc', query: { s: 'doc' }, keywords: ['عقد إيجار'] },
            { id: 'edu', label: 'التعليم', tabId: 'edu', query: { s: 'edu' } },
          ],
        },
      ];
    }
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Searchable);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    const shown = () => [...el.querySelectorAll('[data-section]')].map((e) => [e.getAttribute('data-section'), e.querySelector('small')?.textContent ?? null]);
    const type = (q: string) => {
      input.value = q;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    input.dispatchEvent(new Event('focus'));
    expect(fixture.componentInstance.asked).toBe(1);

    type('ايجار'); // folded: finds «إيجار» inside two lists
    expect(shown()).toEqual([
      ['exp', 'إيجار'],
      ['doc', 'عقد إيجار'],
    ]);
    type('انواع'); // by name: no value shown
    expect(shown()).toEqual([
      ['exp', null],
      ['doc', null],
    ]);
    type('لا شيء');
    expect(shown()).toEqual([]);
    type('');
    expect(shown().map(([id]) => id)).toEqual(['exp', 'doc', 'edu']);
  });
});
