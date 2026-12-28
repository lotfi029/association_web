import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmsDrawer, AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsRecordTop } from '@ui/record-top/record-top';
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

  it('a part deep in the content gives it what must stay, and takes it back when it goes', () => {
    @Component({
      imports: [AmsDrawer, AmsDrawerPage, AmsPageFrame, AmsRecordTop],
      template: `
        <ams-page-frame>
          @if (shown()) {
            <div amsDrawerPage>
              <ams-record-top heading="دفعة" backLabel="الدفعات" backLink="/"><button recordMain type="button" id="main">صرف</button></ams-record-top>
              <ams-drawer sizeKey="x" [open]="true" [tabs]="[{ id: 'a', label: 'أ' }, { id: 'b', label: 'ب' }]" activeTabId="a">
                <p id="content">المحتوى</p>
                <button amsDrawerFoot type="button" id="foot">تعديل</button>
              </ams-drawer>
            </div>
          }
        </ams-page-frame>
      `,
    })
    class RecordPage {
      readonly shown = signal(true);
    }
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(RecordPage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const inTop = () => ['h1', '#main', '[role="tablist"]', '#foot', '#content'].map((q) => !!el.querySelector(`.ams-frame__top ${q}`));
    expect(inTop()).toEqual([true, true, true, true, false]);
    expect(el.querySelectorAll('h1, #main, [role="tablist"], #foot').length).toBe(4);
    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();
    expect(el.querySelector('h1, #main, [role="tablist"], #foot')).toBeNull();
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
