import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmsDrawer, AmsDrawerPage, DrawerTab } from './drawer';

@Component({
  selector: 'app-inner',
  imports: [AmsDrawer],
  template: `
    <ams-drawer sizeKey="spec" [open]="true" title="الدرج" [tabs]="tabs" [(activeTabId)]="active">
      <p class="body">{{ active() }}</p>
      <ams-drawer sizeKey="spec-nested" [open]="true" title="داخلي"><p class="nested">داخلي</p></ams-drawer>
    </ams-drawer>
  `,
})
class Inner {
  readonly tabs: readonly DrawerTab[] = [
    { id: 'info', label: 'البيانات' },
    { id: 'files', label: 'الملفات' },
  ];
  readonly active = signal('info');
}

@Component({
  imports: [AmsDrawerPage, Inner],
  template: `
    <div amsDrawerPage [extraTabs]="extraTabs" [extra]="extra"><app-inner /></div>
    <ng-template #extra let-tab><p class="extra">{{ tab }}</p></ng-template>
  `,
})
class PageHost {
  readonly extraTabs: readonly DrawerTab[] = [{ id: 'overrides', label: 'الصلاحيات الخاصة' }];
}

@Component({ imports: [Inner], template: `<app-inner />` })
class OverlayHost {}

/** D3: ams-drawer renders inline inside `amsDrawerPage` (tabs + the page's extra tab), and as an overlay elsewhere. */
describe('AmsDrawer page mode (D3)', () => {
  it('is an overlay outside a page wrapper', () => {
    const fixture = TestBed.createComponent(OverlayHost);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.ams-scrim').length).toBe(2);
    expect(el.querySelector('.ams-drawer--page')).toBeNull();
  });

  it('renders inline with the drawer tabs plus the page tab; a nested drawer stays an overlay', () => {
    const fixture = TestBed.createComponent(PageHost);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const page = el.querySelector('.ams-drawer--page');
    expect(page).not.toBeNull();
    expect([...page!.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim())).toEqual(['البيانات', 'الملفات', 'الصلاحيات الخاصة']);
    expect(page!.querySelector('.body')?.textContent).toBe('info');
    // the nested drawer is an overlay again
    expect(el.querySelectorAll('.ams-scrim').length).toBe(1);
    // the page's own tab: the drawer body keeps its content, the extra template renders with the tab id
    (page!.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2]).click();
    fixture.detectChanges();
    expect(page!.querySelector('.extra')?.textContent).toBe('overrides');
  });
});

describe('AmsDrawer window: its strip of tabs', () => {
  it('moves between the tabs with the arrow keys, Home and End, and only the chosen one is in the tab order', () => {
    const fixture = TestBed.createComponent(OverlayHost);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const tabs = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')];
    const look = () => tabs().map((t) => [t.getAttribute('aria-selected'), t.tabIndex]);
    const press = (key: string) => {
      (tabs().find((t) => t === document.activeElement) ?? tabs()[0]).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };
    expect(look()).toEqual([['true', 0], ['false', -1]]);
    press('ArrowLeft'); // the next one, right to left
    expect(look()).toEqual([['false', -1], ['true', 0]]);
    expect(document.activeElement).toBe(tabs()[1]);
    press('Home');
    expect(look()).toEqual([['true', 0], ['false', -1]]);
    fixture.nativeElement.remove();
  });
});

@Component({
  imports: [AmsDrawer],
  template: `
    <ams-drawer sizeKey="sfw" [open]="open()" title="نافذة" [pageLink]="link()" (closed)="closedCount = closedCount + 1">
      <p>المحتوى</p>
    </ams-drawer>
  `,
})
class WindowHost {
  readonly open = signal(true);
  readonly link = signal<string | null>('/finance/loans/0193a000-0000-7000-8000-000000000001');
  closedCount = 0;
}

function setViewport(width: number, height = 900): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  window.dispatchEvent(new Event('resize'));
}

function pointer(type: string, clientX: number, clientY = 400): Event {
  const e = new MouseEvent(type, { bubbles: true, clientX, clientY, button: 0 });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  return e;
}

/** SFW (side floating window): the overlay floats at the inline end, resizes from its grip, remembers its size per
 * kind, and full size is the record's page. */
describe('AmsDrawer window (SFW)', () => {
  let router: Router;

  function setup(link: string | null = '/finance/loans/0193a000-0000-7000-8000-000000000001') {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    router = TestBed.inject(Router);
    const fixture = TestBed.createComponent(WindowHost);
    fixture.componentInstance.link.set(link);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const grip = () => el.querySelector<HTMLElement>('[data-testid="drawer-grip"]')!;
    const width = () => Number(grip().getAttribute('aria-valuenow'));
    const key = (k: string) => {
      grip().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      fixture.detectChanges();
    };
    return { fixture, el, grip, width, key, host: fixture.componentInstance };
  }

  beforeEach(() => {
    localStorage.clear();
    setViewport(1440);
  });
  afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    TestBed.resetTestingModule();
  });

  it('floats at the inline end (the left in RTL), opposite the sidebar', () => {
    const { el } = setup();
    const scrim = el.querySelector<HTMLElement>('.ams-scrim')!;
    expect(getComputedStyle(scrim).justifyContent).toBe('flex-end');
    const panel = el.querySelector<HTMLElement>('[data-testid="drawer-window"]')!;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.getAttribute('aria-modal')).toBe('true');
    expect(panel.style.getPropertyValue('--win-w')).toBe('640px');
  });

  it('DS: the resize edge shows no mark and comes after the header, so it is not the first focus', () => {
    const { el, grip } = setup();
    expect(el.querySelector('.ams-drawer__grip-bar')).toBeNull();
    const close = el.querySelector('[data-testid="drawer-close"]')!;
    expect(close.compareDocumentPosition(grip()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the grip is a labelled separator with its range', () => {
    const { grip, width } = setup();
    expect(grip().getAttribute('role')).toBe('separator');
    expect(grip().getAttribute('aria-orientation')).toBe('vertical');
    expect(grip().getAttribute('aria-label')).toBe('تغيير عرض النافذة');
    expect(grip().getAttribute('aria-valuemin')).toBe('360');
    expect(grip().getAttribute('aria-valuemax')).toBe('1416');
    expect(width()).toBe(640);
  });

  it('keys on the grip: ArrowRight widens, ArrowLeft narrows, Home / End; each change is saved', () => {
    const { key, width } = setup();
    key('ArrowRight');
    expect(width()).toBe(680);
    key('ArrowLeft');
    key('ArrowLeft');
    expect(width()).toBe(600);
    key('Home');
    expect(width()).toBe(420);
    key('End');
    expect(width()).toBe(1416);
    expect(JSON.parse(localStorage.getItem('ams.win.sfw')!)).toEqual({ w: 1416 });
  });

  it('double-click goes back to 640', () => {
    const { key, grip, fixture, width } = setup();
    key('End');
    grip().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(width()).toBe(640);
  });

  it('a pointer drag measures from the outer (left) edge: dragging right widens, release snaps and saves', () => {
    const { grip, fixture, width, el } = setup();
    grip().dispatchEvent(pointer('pointerdown', 640));
    grip().dispatchEvent(pointer('pointermove', 720));
    fixture.detectChanges();
    expect(width()).toBe(720);
    expect(el.querySelector('[data-testid="drawer-size-chip"]')?.textContent).toContain('مخصّصة');
    expect(localStorage.getItem('ams.win.sfw')).toBeNull();
    grip().dispatchEvent(pointer('pointermove', 860));
    fixture.detectChanges();
    expect(width()).toBe(860);
    grip().dispatchEvent(pointer('pointerup', 860));
    fixture.detectChanges();
    expect(width()).toBe(880);
    expect(JSON.parse(localStorage.getItem('ams.win.sfw')!)).toEqual({ w: 880 });
    // dragging back left narrows
    grip().dispatchEvent(pointer('pointerdown', 880));
    grip().dispatchEvent(pointer('pointermove', 430));
    grip().dispatchEvent(pointer('pointerup', 430));
    fixture.detectChanges();
    expect(width()).toBe(420);
  });

  it('restores the size of its kind, clamped to this screen', () => {
    localStorage.setItem('ams.win.sfw', JSON.stringify({ w: 5000 }));
    const { width } = setup();
    expect(width()).toBe(1416);
  });

  it('«فتح كصفحة» drops ?open= from history (replaceUrl) before it opens the page, then closes', async () => {
    const { el, fixture, host } = setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const byUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    el.querySelector<HTMLButtonElement>('[data-testid="drawer-page-link"]')!.click();
    await fixture.whenStable();
    await Promise.resolve();
    expect(navigate).toHaveBeenCalledWith([], { queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
    expect(byUrl).toHaveBeenCalledWith('/finance/loans/0193a000-0000-7000-8000-000000000001');
    expect(navigate.mock.invocationCallOrder[0]).toBeLessThan(byUrl.mock.invocationCallOrder[0]);
    expect(host.closedCount).toBe(1);
  });

  for (const [why, outcome] of [
    ['resolves false (a guard refused it, or a newer navigation won)', 'false'],
    ['rejects', 'reject'],
  ] as const) {
    it(`SFW-FIX-2: when the page navigation ${why}, the window closes and can open again`, async () => {
      const { el, fixture, host } = setup();
      vi.spyOn(router, 'navigate').mockResolvedValue(true);
      const byUrl = vi.spyOn(router, 'navigateByUrl');
      if (outcome === 'false') byUrl.mockResolvedValue(false);
      else byUrl.mockRejectedValue(new Error('navigation failed'));
      el.querySelector<HTMLButtonElement>('[data-testid="drawer-page-link"]')!.click();
      await fixture.whenStable();
      await Promise.resolve();
      expect(host.closedCount).toBe(1);
      host.open.set(false);
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="drawer-window"]')).toBeNull();
      host.open.set(true);
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="drawer-window"]')).not.toBeNull();
    });
  }

  it('SFW-FIX-3: a click on the grip (no move) keeps a custom width and saves nothing', () => {
    const { grip, fixture, key, width } = setup();
    // 680 is within 48 px of the 640 snap: the old release snapped it back to 640 and saved.
    key('ArrowRight');
    expect(width()).toBe(680);
    const before = localStorage.getItem('ams.win.sfw');
    grip().dispatchEvent(pointer('pointerdown', 680));
    grip().dispatchEvent(pointer('pointerup', 680));
    grip().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    expect(width()).toBe(680);
    expect(localStorage.getItem('ams.win.sfw')).toBe(before);
  });

  it('a release past the largest size opens the page', async () => {
    const { grip, fixture } = setup();
    const byUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    grip().dispatchEvent(pointer('pointerdown', 640));
    grip().dispatchEvent(pointer('pointermove', 1416 + 80));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="drawer-size-chip"]')?.textContent).toContain('اترك لفتح الصفحة الكاملة');
    grip().dispatchEvent(pointer('pointerup', 1416 + 80));
    await fixture.whenStable();
    await Promise.resolve();
    expect(byUrl).toHaveBeenCalledOnce();
  });

  it('without a page: no button, and the width stops at the largest size', () => {
    const { el, grip, fixture, width } = setup(null);
    const byUrl = vi.spyOn(router, 'navigateByUrl');
    expect(el.querySelector('[data-testid="drawer-page-link"]')).toBeNull();
    grip().dispatchEvent(pointer('pointerdown', 640));
    grip().dispatchEvent(pointer('pointermove', 2000));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="drawer-size-chip"]')?.textContent).not.toContain('اترك');
    grip().dispatchEvent(pointer('pointerup', 2000));
    fixture.detectChanges();
    expect(width()).toBe(1416);
    expect(byUrl).not.toHaveBeenCalled();
  });

  it('Escape still closes; the grip keys never reach the document', () => {
    const { host, key } = setup();
    const onDoc = vi.fn();
    document.addEventListener('keydown', onDoc);
    key('ArrowRight');
    expect(onDoc).not.toHaveBeenCalled();
    document.removeEventListener('keydown', onDoc);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(host.closedCount).toBe(1);
  });

  it('phone: a bottom sheet with two heights, a horizontal grip and a tap that toggles', () => {
    setViewport(390, 844);
    const { el, grip, fixture, width, key } = setup();
    const panel = el.querySelector<HTMLElement>('[data-testid="drawer-window"]')!;
    expect(panel.classList).toContain('ams-drawer--sheet');
    expect(panel.style.getPropertyValue('--win-h')).toBe('50dvh');
    expect(grip().getAttribute('aria-orientation')).toBe('horizontal');
    expect(grip().getAttribute('aria-label')).toBe('تغيير ارتفاع النافذة');
    expect([...el.querySelectorAll('.ams-drawer__heights [role="radio"]')].map((b) => b.textContent?.trim())).toEqual(['نصف', 'ثلاثة أرباع']);
    grip().click();
    fixture.detectChanges();
    expect(width()).toBe(75);
    key('ArrowDown');
    expect(width()).toBe(50);
    key('ArrowUp');
    expect(width()).toBe(75);
  });
});

/** SFW: the inline page mode is unchanged - no grip, no «فتح كصفحة». */
describe('AmsDrawer page mode keeps no window controls (SFW)', () => {
  it('has no grip, no button and no size', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(PageHost);
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement.querySelector('.ams-drawer--page');
    // (the page's own controls - Inner nests an overlay drawer in the body, which has its own)
    expect(page.querySelector(':scope > [data-testid="drawer-grip"]')).toBeNull();
    expect(page.querySelector(':scope > .ams-drawer__head')).toBeNull();
    expect(page.querySelector(':scope > [data-testid="drawer-size-chip"]')).toBeNull();
    expect(page.style.getPropertyValue('--win-w')).toBe('');
  });
});

@Component({
  imports: [AmsDrawer],
  template: `<ams-drawer sizeKey="spec-full" [open]="true" title="نموذج طويل" [fullOnPhone]="true"><p>المحتوى</p><div amsDrawerFoot>حفظ</div></ams-drawer>`,
})
class FullHost {}

describe('AmsDrawer: a window that fills the phone', () => {
  const width = window.innerWidth;
  afterEach(() => setViewport(width));

  function open(at: number) {
    setViewport(at);
    const fixture = TestBed.createComponent(FullHost);
    fixture.detectChanges();
    const panel = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    return { panel, sizes: panel.querySelector('.ams-drawer__heights, [data-testid="drawer-grip"]') };
  }

  it('takes the whole screen on a phone, with nothing to pull or pick a height with, and keeps its foot and close button', () => {
    const { panel, sizes } = open(390);
    expect(panel.style.getPropertyValue('--win-h')).toBe('100dvh');
    expect(sizes).toBeNull();
    expect(panel.querySelector('.ams-drawer__foot')!.textContent).toContain('حفظ');
    expect(panel.querySelector('[data-testid="drawer-close"]')).not.toBeNull();
  });

  it('is the usual side window on a wider screen', () => {
    const { panel, sizes } = open(1440);
    expect(panel.style.getPropertyValue('--win-h')).toBe('');
    expect(panel.style.getPropertyValue('--win-w')).toBe('640px');
    expect(sizes).not.toBeNull();
  });
});

@Component({
  imports: [AmsDrawer],
  template: `<ams-drawer sizeKey="spec-step" [open]="true" title="تعديل" meta="منى السيد" [steppedIn]="step()" (back)="said.push('back')" (closed)="said.push('closed')"><p>نص</p></ams-drawer>`,
})
class StepHost {
  readonly step = signal(true);
  readonly said: string[] = [];
}

describe('AmsDrawer, a step inside the record', () => {
  it('«رجوع» leads the header; it, Escape and the backdrop go back one step, «إغلاق» closes', () => {
    const fixture = TestBed.createComponent(StepHost);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="drawer-head"] button')?.getAttribute('aria-label')).toBe('رجوع');
    el.querySelector<HTMLElement>('[data-testid="drawer-back"]')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    el.querySelector<HTMLElement>('.ams-scrim')!.click();
    el.querySelector<HTMLElement>('[data-testid="drawer-close"]')!.click();
    expect(fixture.componentInstance.said).toEqual(['back', 'back', 'back', 'closed']);
  });

  it('without a step there is no «رجوع», and Escape closes', () => {
    const fixture = TestBed.createComponent(StepHost);
    fixture.componentInstance.step.set(false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="drawer-back"]')).toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(fixture.componentInstance.said).toEqual(['closed']);
  });
});
