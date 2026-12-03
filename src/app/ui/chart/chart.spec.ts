import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsBarPair, BarPairPoint } from './bar-pair';
import { ChartSeries, percentOf, toneVar } from './chart';
import { AmsLineChart, LinePoint } from './line-chart';
import { AmsRing } from './ring';
import { AmsSplitBar, SplitRow } from './split-bar';
import { AmsStackedBar, StackedSegment } from './stacked-bar';
import { AmsTrend } from './trend';

const SERIES: ChartSeries[] = [
  { key: 'p', label: 'مخطط', tone: 'planned' },
  { key: 'd', label: 'منتج', tone: 'produced' },
];

@Component({
  imports: [AmsBarPair, AmsStackedBar, AmsSplitBar, AmsRing, AmsLineChart, AmsTrend],
  template: `
    <ams-bar-pair [series]="series" [points]="bars()" caption="سبعة أيام" />
    <ams-stacked-bar [segments]="segments()" caption="البنود" />
    <ams-split-bar [rows]="rows()" caption="الصرف" />
    <ams-ring [value]="ring()" [secondary]="40" caption="الموسم" />
    <ams-line-chart [points]="line()" [target]="target()" caption="التكلفة" />
    <ams-trend [change]="change()" [goodWhen]="goodWhen()" against="عن الأسبوع الماضي" />
  `,
})
class Host {
  readonly series = SERIES;
  readonly bars = signal<BarPairPoint[]>([
    { key: 'a', label: 'السبت', values: [10, 5] },
    { key: 'b', label: 'الأحد', values: [20, null] },
  ]);
  readonly segments = signal<StackedSegment[]>([
    { key: 'r', label: 'جاهز', value: 3, tone: 'success' },
    { key: 'w', label: 'بانتظار', value: 0, tone: 'warning' },
  ]);
  readonly rows = signal<SplitRow[]>([
    { key: 'm', label: 'مواد', value: 75, tone: 'accent' },
    { key: 'g', label: 'غاز', value: 25, tone: 'warning' },
  ]);
  readonly ring = signal<number | null>(62.4);
  readonly line = signal<LinePoint[]>([
    { key: '1', label: 'أ', value: 10 },
    { key: '2', label: 'ب', value: null },
    { key: '3', label: 'ج', value: 12 },
    { key: '4', label: 'د', value: 14 },
  ]);
  readonly target = signal<number | null>(11);
  readonly change = signal<number | null>(12.4);
  readonly goodWhen = signal<'up' | 'down'>('up');
}

function render() {
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('ui/chart', () => {
  it('maps tones to tokens and clamps percentages', () => {
    expect(toneVar('produced')).toBe('var(--chart-produced)');
    expect(toneVar('danger')).toBe('var(--danger)');
    expect(percentOf(5, 10)).toBe(50);
    expect(percentOf(50, 10)).toBe(100);
    expect(percentOf(null, 10)).toBe(0);
    expect(percentOf(3, 0)).toBe(0);
  });

  it('bar pair scales to the largest value and keeps every figure in the table', () => {
    const { el } = render();
    const bars = el.querySelectorAll<HTMLElement>('.ams-bars__bar');
    expect(bars).toHaveLength(4);
    expect(bars[0].style.height).toBe('50%');
    expect(bars[2].style.height).toBe('100%');
    expect(bars[3].style.height).toBe('0%');
    const cells = Array.from(el.querySelectorAll('.ams-bars table td')).map((td) => td.textContent?.trim());
    expect(cells).toEqual(['10', '5', '20', '—']);
  });

  it('stacked bar leaves a zero segment out of the bar but not out of the legend', () => {
    const { el } = render();
    expect(el.querySelectorAll('.ams-stack__bar span')).toHaveLength(1);
    expect(el.querySelectorAll('.ams-stack__legend li')).toHaveLength(2);
  });

  it('split bar shows each share of the total', () => {
    const { el } = render();
    const shares = Array.from(el.querySelectorAll('.ams-split__share')).map((s) => s.textContent?.trim());
    expect(shares).toEqual(['75%', '25%']);
  });

  it('ring shows the rounded percent, «—» when unknown', () => {
    const { fixture, el } = render();
    expect(el.querySelector('.ams-ring__center b')?.textContent?.trim()).toBe('62%');
    fixture.componentInstance.ring.set(null);
    fixture.detectChanges();
    expect(el.querySelector('.ams-ring__center b')?.textContent?.trim()).toBe('—');
  });

  it('line chart breaks at a missing value and draws the target', () => {
    const { el } = render();
    expect(el.querySelectorAll('.ams-line__path')).toHaveLength(1);
    expect(el.querySelectorAll('.ams-line__dot')).toHaveLength(3);
    expect(el.querySelector('.ams-line__target')).not.toBeNull();
  });

  it('trend reads a rise in cost as bad', () => {
    const { fixture, el } = render();
    expect(el.querySelector('.ams-trend--good')).not.toBeNull();
    fixture.componentInstance.goodWhen.set('down');
    fixture.detectChanges();
    expect(el.querySelector('.ams-trend--bad')).not.toBeNull();
    fixture.componentInstance.change.set(null);
    fixture.detectChanges();
    expect(el.querySelector('.ams-trend')).toBeNull();
  });
});
