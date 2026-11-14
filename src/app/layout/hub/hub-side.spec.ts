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
});
