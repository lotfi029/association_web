import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsPageFrame, frameLayout } from './page-frame';

const AT_REST = { figuresMove: false, tight: false };

describe('frameLayout: what stays, and what moves', () => {
  it('everything stays while the content keeps its least height', () => {
    expect(frameLayout(400, 200, false, AT_REST)).toEqual({ figuresMove: false, tight: false });
  });

  it('the figures move with the content first, and only then does the frame scroll as one', () => {
    expect(frameLayout(300, 200, false, AT_REST)).toEqual({ figuresMove: true, tight: false });
    expect(frameLayout(100, 200, false, AT_REST)).toEqual({ figuresMove: true, tight: true });
  });

  it('up to 900px the figures always move', () => {
    expect(frameLayout(2000, 200, true, AT_REST)).toEqual({ figuresMove: true, tight: false });
  });

  it('a window right at the limit does not go to and fro', () => {
    expect(frameLayout(159, 0, false, AT_REST).tight).toBe(true);
    expect(frameLayout(165, 0, false, { figuresMove: true, tight: true }).tight).toBe(true);
    expect(frameLayout(184, 0, false, { figuresMove: true, tight: true }).tight).toBe(false);
  });
});

@Component({
  imports: [AmsPageFrame, AmsFitRows],
  template: `
    <ams-page-frame>
      <h1 frameTitle>الأصناف</h1>
      <button frameMain type="button" id="new">صنف جديد</button>
      <p frameFigures id="figures">الأرقام</p>
      <p frameTabs id="own-tabs">التبويبات</p>
      <div id="card"><div id="rows" amsFitRows [rowHeight]="76" [reserve]="101" (fitRows)="fits.push($event)"></div></div>
      <p framePager id="pager">الصفحات</p>
    </ams-page-frame>
  `,
})
class Screen {
  readonly fits: number[] = [];
}

describe('AmsPageFrame', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives each part its place', () => {
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const order = [...el.querySelectorAll('h1, #new, #figures, #own-tabs, #rows, #pager')].map((e) => e.id || e.tagName);
    expect(order).toEqual(['H1', 'new', 'figures', 'own-tabs', 'rows', 'pager']);
  });

  it('a list inside counts its rows by its own box, not by the window', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.id === 'card' ? 101 + 76 * 7 + 20 : 0;
    });
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    expect(fixture.componentInstance.fits).toEqual([7]);
  });
});
