import { Component, forwardRef, signal, type TemplateRef, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AMS_PAGE_AROUND, AmsPageFrame, frameLayout, givesFrame, type PageAround } from './page-frame';

const AT_REST = { figuresMove: false, tight: false };

describe('frameLayout: what stays, and what moves', () => {
  it('everything stays while the content keeps its least height', () => {
    expect(frameLayout(400, 200, false, AT_REST)).toEqual({ figuresMove: false, tight: false });
  });

  it('the figures move with the content first, and only then does the frame scroll as one', () => {
    expect(frameLayout(300, 200, false, AT_REST)).toEqual({ figuresMove: true, tight: false });
    expect(frameLayout(100, 200, false, AT_REST)).toEqual({ figuresMove: true, tight: true });
  });

  it('on a phone the figures always move', () => {
    expect(frameLayout(2000, 200, true, AT_REST)).toEqual({ figuresMove: true, tight: false });
  });

  it('a window right at the limit does not go to and fro', () => {
    expect(frameLayout(119, 0, false, AT_REST).tight).toBe(true);
    expect(frameLayout(125, 0, false, { figuresMove: true, tight: true }).tight).toBe(true);
    expect(frameLayout(144, 0, false, { figuresMove: true, tight: true }).tight).toBe(false);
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
      <div id="card"><div id="rows" amsFitRows [rowHeight]="row()" [reserve]="101" (fitRows)="fits.push($event)"></div></div>
      <p framePager id="pager">الصفحات</p>
    </ams-page-frame>
  `,
})
class Screen {
  readonly fits: number[] = [];
  readonly row = signal(76);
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
                <p amsDrawerLead id="lead">المطلوب الآن</p>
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
    // What the record asks for now is above its tabs, as in its window.
    expect([...el.querySelectorAll('.ams-frame__top :is(#lead, [role="tablist"])')].map((e) => e.id || 'tabs')).toEqual(['lead', 'tabs']);
    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();
    expect(el.querySelector('h1, #main, #lead, [role="tablist"], #foot')).toBeNull();
  });

  it('its content can be reached with the keyboard when it scrolls and holds nothing to press (a person who only reads)', async () => {
    @Component({ imports: [AmsPageFrame], template: `<ams-page-frame><p>سطر</p></ams-page-frame>` })
    class Reading {}
    let longer = 600;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top: 0, bottom: 300, left: 0, right: 300, width: 300, height: 300, x: 0, y: 0, toJSON: () => ({}) }));
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 300);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ams-frame__body') ? longer : 300;
    });
    const fixture = TestBed.createComponent(Reading);
    const body = () => (fixture.nativeElement as HTMLElement).querySelector('.ams-frame__body')!;
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await new Promise((done) => requestAnimationFrame(() => done(null)));
      }
      fixture.detectChanges();
    };
    await settle();
    expect(body().getAttribute('tabindex')).toBe('0');
    // With room for all of it nothing scrolls, and Tab does not stop on it.
    longer = 300;
    (fixture.debugElement.children[0].componentInstance as AmsPageFrame).again();
    await settle();
    expect(body().getAttribute('tabindex')).toBeNull();
  });

  it('a list inside counts its rows by its own box, not by the window', () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.id === 'card' ? 101 + 76 * 7 + 20 : 0;
    });
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    expect(fixture.componentInstance.fits).toEqual([7]);
  });

  it('a list counts again when its rows become another height: a table that turned into cards', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 101 + 76 * 14);
    const fixture = TestBed.createComponent(Screen);
    fixture.detectChanges();
    fixture.componentInstance.row.set(152);
    fixture.detectChanges();
    await new Promise((done) => requestAnimationFrame(done));
    await new Promise((done) => requestAnimationFrame(done));
    expect(fixture.componentInstance.fits).toEqual([14, 7]);
  });
});

describe('the main button that comes late', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gets its room under the content when it appears, though nothing else on the page changes its size', async () => {
    @Component({
      imports: [AmsPageFrame],
      template: `<ams-page-frame><ng-container frameMain>@if (offered()) {<button type="button">شراء</button>}</ng-container><p>المحتوى</p></ams-page-frame>`,
    })
    class Late {
      readonly offered = signal(false);
    }
    // A phone: the frame ends at 800, and a main button that is there is fixed from 740 on. An empty place is not fixed (`_frame.scss`).
    const box = (top: number, bottom: number): DOMRect => ({ top, bottom, height: bottom - top, left: 0, right: 390, width: 390, x: 0, y: top }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ams-main') ? box(740, 800) : box(0, 800);
    });
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => [box(0, 800)] as unknown as DOMRectList);
    const styleOf = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((e) => {
      const style = styleOf(e);
      if (!e.classList.contains('ams-main') || e.childElementCount === 0) return style;
      return new Proxy(style, { get: (of, name) => (name === 'position' ? 'fixed' : (Reflect.get(of, name) as unknown)) });
    });
    const drawn = () => new Promise((r) => requestAnimationFrame(() => r(null)));
    const fixture = TestBed.createComponent(Late);
    fixture.detectChanges();
    await drawn();
    fixture.detectChanges();
    const under = (): string => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('ams-page-frame')!.style.getPropertyValue('--frame-under');
    expect(under()).toBe('0px');
    fixture.componentInstance.offered.set(true);
    fixture.detectChanges();
    await drawn();
    fixture.detectChanges();
    expect(under()).toBe('60px');
  });
});

describe('givesFrame: two parts for one place of the frame', () => {
  it('the second one gets the place when the first one leaves it', () => {
    @Component({ template: `<ng-template #part />` })
    class Giver {
      readonly part = viewChild.required<TemplateRef<unknown>>('part');
      readonly on = signal(true);
      constructor() {
        givesFrame(slot, () => this.part(), () => this.on());
      }
    }
    const slot = signal<TemplateRef<unknown> | null>(null);
    const [first, second] = [TestBed.createComponent(Giver), TestBed.createComponent(Giver)];
    first.detectChanges();
    second.detectChanges();
    expect(slot()).toBe(first.componentInstance.part());
    first.componentInstance.on.set(false);
    first.detectChanges();
    expect(slot()).toBe(second.componentInstance.part());
    first.componentInstance.on.set(true);
    first.detectChanges();
    expect(slot()).toBe(second.componentInstance.part());
    second.destroy();
    expect(slot()).toBe(first.componentInstance.part());
    first.destroy();
    expect(slot()).toBeNull();
  });
});

describe('a page around the frame', () => {
  @Component({ imports: [AmsPageFrame], template: `<ams-page-frame><p>النافذة</p></ams-page-frame>`, selector: 'app-inner' })
  class Inner {}

  @Component({
    imports: [AmsPageFrame, AmsDrawer, AmsDialog, Inner],
    providers: [{ provide: AMS_PAGE_AROUND, useExisting: forwardRef(() => Around) }],
    template: `
      <ng-template #title><h1>العنوان</h1></ng-template>
      <ng-template #tabs />
      @if (a()) { <ams-page-frame id="a" /> }
      @if (b()) { <ams-page-frame id="b" /> }
      <ams-drawer sizeKey="x" [open]="window()"><app-inner /></ams-drawer>
      <ams-dialog title="نافذة" [open]="dialog()"><app-inner /></ams-dialog>
    `,
  })
  class Around implements PageAround {
    readonly a = signal(true);
    readonly b = signal(false);
    readonly window = signal(false);
    readonly dialog = signal(false);
    readonly title = viewChild<TemplateRef<unknown>>('title');
    readonly tabs = viewChild<TemplateRef<unknown>>('tabs');
    readonly aside = signal(undefined);
    readonly menu = signal(undefined);
    readonly side = signal(undefined);
    readonly panelId = signal(null);
    readonly frames = signal(0);
  }

  function setup() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Around);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance };
  }

  it('knows a frame is there until the last one goes', () => {
    const { fixture, page } = setup();
    expect(page.frames()).toBe(1);
    page.b.set(true);
    page.a.set(false);
    fixture.detectChanges();
    expect(page.frames()).toBe(1);
    page.b.set(false);
    fixture.detectChanges();
    expect(page.frames()).toBe(0);
  });

  it('a frame in a window is not the page\'s: it shows no title of it, and the page keeps its own', () => {
    const { fixture, page } = setup();
    page.window.set(true);
    page.dialog.set(true);
    fixture.detectChanges();
    expect(document.querySelectorAll('app-inner').length).toBe(2);
    expect([document.querySelectorAll('app-inner h1').length, page.frames()]).toEqual([0, 1]);
    page.window.set(false);
    page.dialog.set(false);
    fixture.detectChanges();
    expect(page.frames()).toBe(1);
  });
});

describe('what the page around shows at the end of the title\'s row', () => {
  @Component({
    imports: [AmsListFrame, AmsPageFrame],
    template: `
      <ng-template #aside><a id="settings">إعدادات الحسابات</a></ng-template>
      <ams-page-frame>
        @if (list()) {
          <ams-list-frame heading="الحركات" testId="tx" [rowCount]="0" />
        } @else {
          <p>نظرة عامة</p>
        }
      </ams-page-frame>
    `,
    providers: [{ provide: AMS_PAGE_AROUND, useExisting: forwardRef(() => WithAside) }],
  })
  class WithAside implements PageAround {
    readonly list = signal(true);
    readonly aside = viewChild<TemplateRef<unknown>>('aside');
    readonly title = signal(undefined);
    readonly tabs = signal(undefined);
    readonly menu = signal(undefined);
    readonly side = signal(undefined);
    readonly panelId = signal(null);
    readonly frames = signal(0);
  }

  it('stands in the row of a list that has its own title, and in the frame\'s own row without one', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(WithAside);
    const places = () => {
      for (let i = 0; i < 4; i++) fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll('#settings')].map((e) => (e.closest('.ams-list__head') ? 'list' : e.closest('.ams-frame__title') ? 'frame' : 'nowhere'));
    };
    expect(places()).toEqual(['list']);
    fixture.componentInstance.list.set(false);
    expect(places()).toEqual(['frame']);
  });
});
