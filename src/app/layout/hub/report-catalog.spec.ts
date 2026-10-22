import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogSection, ReportCatalog } from './report-catalog';

const SECTIONS: readonly CatalogSection[] = [
  {
    id: 'inventory',
    label: 'المخزون',
    icon: 'package',
    cards: [
      { id: 'current-stock', label: 'المخزون الحالي', description: 'كل دفعة برصيد موجب.', needsChoice: false, path: '/reports', query: { m: 'inventory', r: 'current-stock' }, external: false },
      { id: 'beneficiary-assistance', label: 'مساعدات مستفيد', description: 'حسب الأصناف.', needsChoice: true, path: '/reports', query: { m: 'inventory', r: 'beneficiary-assistance' }, external: false },
    ],
  },
  {
    id: 'kitchen',
    label: 'المطبخ',
    icon: 'chef',
    cards: [{ id: 'r1-production', label: 'تقرير الإنتاج', description: 'من «أوامر الإنتاج».', needsChoice: false, path: '/kitchen/production', query: { tab: 'orders' }, external: true }],
  },
];

@Component({ imports: [ReportCatalog], template: `<app-report-catalog [sections]="sections" [module]="module()" />` })
class Host {
  readonly sections = SECTIONS;
  readonly module = signal<string | null>(null);
}

describe('app-report-catalog (UIA-R)', () => {
  afterEach(() => TestBed.resetTestingModule());

  const setup = () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const cards = () => [...el.querySelectorAll('[data-report]')].map((c) => c.getAttribute('data-report'));
    const search = (text: string) => {
      const input = el.querySelector<HTMLInputElement>('[data-testid="report-search"]')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, el, cards, search };
  };

  it('lists every section with its icon, name and count, and each card as a link with its badges', () => {
    const { el, cards } = setup();
    expect(cards()).toEqual(['current-stock', 'beneficiary-assistance', 'r1-production']);
    expect([...el.querySelectorAll('.rcat__count')].map((c) => c.textContent)).toEqual(['2', '1']);
    expect(el.querySelector('[data-report="beneficiary-assistance"]')!.textContent).toContain('يحتاج اختيار');
    expect(el.querySelector('[data-report="r1-production"]')!.textContent).toContain('يُفتح من سجله');
    expect(el.querySelector('[data-report="current-stock"]')!.tagName).toBe('A');
    expect(el.querySelector('[data-report="r1-production"]')!.getAttribute('href')).toBe('/kitchen/production?tab=orders');
    expect([...el.querySelectorAll('[data-side-tab]')].map((c) => c.getAttribute('data-tab-id'))).toEqual(['inventory', 'kitchen']);
  });

  it('searches names and descriptions with Arabic folding, keeping the count per section', () => {
    const { el, cards, search } = setup();
    search('اصناف');
    expect(cards()).toEqual(['beneficiary-assistance']);
    expect([...el.querySelectorAll('.rcat__count')].map((c) => c.textContent)).toEqual(['1']);
    search('لا يوجد شيء كهذا');
    expect(el.querySelector('.rcat__empty')!.textContent).toBe('لا يوجد تقرير بهذا الاسم.');
  });

  it('shows one module when `m` names it', () => {
    const { fixture, cards, el } = setup();
    fixture.componentInstance.module.set('kitchen');
    fixture.detectChanges();
    expect(cards()).toEqual(['r1-production']);
    expect(el.querySelector('.rcat__chip--on')!.textContent!.trim()).toBe('المطبخ');
  });
});
