import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSidebar, clampSidebarWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, SidebarGroupLinks, SidebarPageLink } from './app-sidebar';

const link = (id: string, label: string, badge: number | null = null): SidebarPageLink => ({
  id,
  label,
  icon: 'file',
  path: `/${id}`,
  query: null,
  badge,
});

const GROUPS: readonly SidebarGroupLinks[] = [
  { id: 'inv', label: 'المخزون', icon: 'package', badge: 3, pages: [link('stockentries', 'حركات المخزون', 3), link('stock', 'الأرصدة')] },
  { id: 'kit', label: 'المطبخ', icon: 'chef', badge: null, pages: [link('ktoday', 'اليوم'), link('kprod', 'الإنتاج'), link('kmeals', 'الوجبات')] },
  { id: null, label: '', icon: 'house', badge: null, pages: [link('reports', 'التقارير')] },
];

@Component({
  imports: [AppSidebar],
  template: `
    <app-sidebar
      [home]="home"
      [groups]="groups"
      [activePageId]="active()"
      [rail]="rail()"
      [pinned]="pinnedLinks()"
      [width]="width()"
      (widthChanged)="widths.push($event)"
      (collapseToggled)="collapses = collapses + 1"
      (closed)="closes = closes + 1"
      (pinToggled)="pinned.push($event)"
    />
  `,
})
class Host {
  readonly home = link('home', 'الرئيسية');
  readonly groups = GROUPS;
  readonly active = signal<string | null>('kprod');
  readonly rail = signal(true);
  readonly pins = signal<readonly string[]>([]);
  /** The pages whose name another pinned page has too, with their module. */
  readonly modules = signal<Readonly<Record<string, string>>>({});
  readonly pinnedLinks = computed<readonly SidebarPageLink[]>(() => {
    const pages = GROUPS.flatMap((g) => g.pages);
    return this.pins().map((id) => ({ ...(pages.find((p) => p.id === id) ?? link(id, id)), module: this.modules()[id] }));
  });
  collapses = 0;
  closes = 0;
  readonly pinned: string[] = [];
  readonly width = signal<number | null>(null);
  readonly widths: number[] = [];
}

function setup(init?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  init?.(fixture.componentInstance);
  document.body.append(fixture.nativeElement);
  fixture.detectChanges();
  TestBed.tick();
  const el: HTMLElement = fixture.nativeElement;
  const mod = (id: string) => el.querySelector<HTMLButtonElement>(`[data-mod-id="${id}"]`)!;
  const flyout = () => el.querySelector<HTMLElement>('[data-testid="sb-flyout"]');
  const render = () => {
    fixture.detectChanges();
    TestBed.tick();
  };
  return { fixture, el, host: fixture.componentInstance, mod, flyout, render };
}

describe('app-sidebar (UIA-S)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    TestBed.resetTestingModule();
  });

  it('keeps every data-nav-id on exactly one element, with pins and a flyout rendered [W3]', () => {
    const { el, mod, render, flyout } = setup((h) => h.pins.set(['kprod', 'stockentries']));
    mod('kit').focus();
    render();
    expect(flyout()).not.toBeNull();
    const ids = [...el.querySelectorAll('[data-nav-id]')].map((e) => e.getAttribute('data-nav-id'));
    expect(ids).toEqual(['home', 'stockentries', 'stock', 'ktoday', 'kprod', 'kmeals', 'reports']);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...el.querySelectorAll('[data-pin-nav-id]')].map((e) => e.getAttribute('data-pin-nav-id'))).toEqual(['kprod', 'stockentries']);
    expect([...el.querySelectorAll('[data-flyout-nav-id]')].map((e) => e.getAttribute('data-flyout-nav-id'))).toEqual(['ktoday', 'kprod', 'kmeals']);
  });

  it('shows the logo as one drawing in the colour of its text, and no picture, open and collapsed', () => {
    const { el, host, render } = setup((h) => h.rail.set(false));
    const brand = el.querySelector<HTMLElement>('.sb__brand')!;
    for (const rail of [false, true]) {
      host.rail.set(rail);
      render();
      expect(brand.querySelectorAll('ams-brand-mark svg path').length).toBe(1);
      expect(brand.querySelector('path')!.getAttribute('fill')).toBe('currentColor');
      expect(el.querySelector('img')).toBeNull();
    }
    expect(brand.textContent).toContain('رواد');
    expect(brand.textContent).toContain('للأعمال الخيرية');
  });

  it('collapsed: the module of the current page is announced as current, and only that one', () => {
    const { host, mod, render } = setup();
    expect(mod('kit').getAttribute('aria-current')).toBe('true');
    expect(mod('inv').getAttribute('aria-current')).toBeNull();
    host.active.set('stock');
    render();
    expect(mod('kit').getAttribute('aria-current')).toBeNull();
    expect(mod('inv').getAttribute('aria-current')).toBe('true');
    host.active.set('home');
    render();
    expect(mod('inv').getAttribute('aria-current')).toBeNull();
  });

  it('open: the current page is marked, and its module takes the mark while it is closed by hand', () => {
    const { el, mod, render } = setup((h) => h.rail.set(false));
    const marked = () => [...el.querySelectorAll('[aria-current]')].map((e) => e.getAttribute('data-nav-id') ?? e.getAttribute('data-mod-id'));
    expect(mod('kit').getAttribute('aria-expanded')).toBe('true');
    expect(marked()).toEqual(['kprod']);
    expect(mod('kit').getAttribute('aria-current')).toBeNull();
    mod('kit').click();
    render();
    expect(el.querySelector<HTMLElement>('#sb-group-kit')!.hidden).toBe(true);
    expect(mod('kit').getAttribute('aria-current')).toBe('true');
  });

  it('phone: the menu has «إغلاق» in its header, which asks to close it; on a desktop there is none, open or collapsed', () => {
    const closeButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.sb__brand button[aria-label="إغلاق"]');
    const desktop = setup((h) => h.rail.set(false));
    expect(closeButton(desktop.el)).toBeNull();
    desktop.host.rail.set(true);
    desktop.render();
    expect(closeButton(desktop.el)).toBeNull();
    desktop.fixture.destroy();

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    const phone = setup();
    closeButton(phone.el)!.click();
    expect(phone.host.closes).toBe(1);
  });

  it('labels the collapse button by state and emits on click', () => {
    const { el, host, render } = setup((h) => h.rail.set(false));
    const button = el.querySelector<HTMLButtonElement>('[data-testid="sb-collapse"] button')!;
    expect(button.textContent!.trim()).toBe('طي القائمة');
    button.click();
    expect(host.collapses).toBe(1);
    host.rail.set(true);
    render();
    expect(button.textContent!.trim()).toBe('توسيع القائمة');
    expect(el.querySelector('app-sidebar')!.classList).toContain('app-sidebar--rail');
  });

  it('expanded: a module button is an accordion, with no menu popup', () => {
    const { mod, render, flyout } = setup((h) => h.rail.set(false));
    expect(mod('inv').getAttribute('aria-haspopup')).toBeNull();
    expect(mod('inv').getAttribute('aria-expanded')).toBe('false');
    mod('inv').click();
    render();
    expect(mod('inv').getAttribute('aria-expanded')).toBe('true');
    expect(flyout()).toBeNull();
  });

  it('rail: focus opens a menu beside the rail, outside the scroll area, with the module title and its pages', () => {
    const { el, mod, render, flyout } = setup();
    expect(mod('kit').getAttribute('aria-haspopup')).toBe('menu');
    expect(mod('kit').getAttribute('aria-expanded')).toBe('false');
    mod('kit').focus();
    render();
    const panel = flyout()!;
    expect(panel.getAttribute('role')).toBe('menu');
    expect(mod('kit').getAttribute('aria-expanded')).toBe('true');
    expect(mod('kit').getAttribute('aria-controls')).toBe(panel.id);
    expect(el.querySelector(`#${panel.getAttribute('aria-labelledby')}`)!.textContent).toBe('المطبخ');
    expect(panel.closest('.sb__scroll')).toBeNull();
    expect(panel.querySelectorAll('[role="menuitem"]').length).toBe(3);
    expect(panel.querySelector('[aria-current="page"]')!.getAttribute('data-flyout-nav-id')).toBe('kprod');
  });

  it('rail: a hover opens after 120 ms, and leaving closes after 200 ms', () => {
    vi.useFakeTimers();
    const { mod, render, flyout } = setup();
    mod('inv').dispatchEvent(new PointerEvent('pointerenter'));
    vi.advanceTimersByTime(100);
    render();
    expect(flyout()).toBeNull();
    vi.advanceTimersByTime(30);
    render();
    expect(flyout()).not.toBeNull();
    mod('inv').dispatchEvent(new PointerEvent('pointerleave'));
    vi.advanceTimersByTime(150);
    render();
    expect(flyout()).not.toBeNull();
    vi.advanceTimersByTime(60);
    render();
    expect(flyout()).toBeNull();
  });

  it('rail: Enter opens and focuses the first item; ↓ ↑ Home End move inside the menu', async () => {
    const { fixture, mod, render, flyout } = setup();
    mod('kit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    render();
    await fixture.whenStable();
    const items = () => [...flyout()!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const focused = () => (document.activeElement as HTMLElement).getAttribute('data-flyout-nav-id');
    expect(focused()).toBe('ktoday');
    const key = (k: string) => flyout()!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowDown');
    expect(focused()).toBe('kprod');
    key('End');
    expect(focused()).toBe('kmeals');
    key('ArrowDown');
    expect(focused()).toBe('ktoday');
    key('ArrowUp');
    expect(focused()).toBe('kmeals');
    key('Home');
    expect(focused()).toBe('ktoday');
    expect(items().length).toBe(3);
  });

  it('rail: Escape closes the menu and puts focus back on its module button', async () => {
    const { fixture, mod, render, flyout } = setup();
    mod('kit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    render();
    await fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    render();
    expect(flyout()).toBeNull();
    expect(document.activeElement).toBe(mod('kit'));
  });

  it('rail: a module with waiting work says how much in its name; one with none says only its name', () => {
    const { mod } = setup();
    expect(mod('inv').textContent!.trim()).toBe('المخزون، 3 بحاجة إلى إجراء');
    expect(mod('kit').textContent!.trim()).toBe('المطبخ');
  });

  it('rail: a press outside closes the menu and puts focus back on its module button', async () => {
    const { fixture, mod, render, flyout } = setup();
    mod('kit').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    render();
    await fixture.whenStable();
    // A real press: the pointer goes down, focus leaves the menu for nothing, then the click arrives.
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    (document.activeElement as HTMLElement).blur();
    document.body.click();
    render();
    expect(flyout()).toBeNull();
    expect(document.activeElement).toBe(mod('kit'));
  });

  it('rail: a press on a field of the page closes the menu and leaves the focus in the field', () => {
    const { mod, render, flyout } = setup();
    const field = document.createElement('input');
    document.body.append(field);
    mod('kit').focus();
    render();
    field.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    field.focus();
    field.click();
    render();
    expect(flyout()).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it('rail: a click outside, or a scroll of the list, closes the menu', () => {
    const { el, mod, render, flyout } = setup();
    mod('kit').focus();
    render();
    document.body.click();
    render();
    expect(flyout()).toBeNull();
    mod('inv').click();
    render();
    expect(flyout()).not.toBeNull();
    el.querySelector('.sb__scroll')!.dispatchEvent(new Event('scroll'));
    render();
    expect(flyout()).toBeNull();
  });

  it('pins: «المثبّتة» lists the pinned pages; the toggle emits and is disabled at five', () => {
    const { el, host, render } = setup((h) => {
      h.rail.set(false);
      h.pins.set([]);
    });
    expect(el.querySelector<HTMLElement>('[data-testid="sb-pins"]')!.hidden).toBe(true);
    const toggle = (id: string) => el.querySelector(`[data-nav-id="${id}"]`)!.parentElement!.querySelector<HTMLButtonElement>('ams-pin-button button')!;
    expect(toggle('kprod').getAttribute('aria-label')).toBe('تثبيت الإنتاج');
    toggle('kprod').click();
    expect(host.pinned).toEqual(['kprod']);
    host.pins.set(['kprod']);
    render();
    expect(el.querySelector<HTMLElement>('[data-testid="sb-pins"]')!.hidden).toBe(false);
    expect(toggle('kprod').getAttribute('aria-label')).toBe('إلغاء تثبيت الإنتاج');
    expect(toggle('kprod').getAttribute('aria-pressed')).toBe('true');
    host.pins.set(['a', 'b', 'c', 'd', 'kprod']);
    render();
    expect(toggle('stock').disabled).toBe(true);
    expect(toggle('stock').getAttribute('aria-label')).toBe('تثبيت الأرصدة (الحد 5 صفحات)');
    expect(toggle('kprod').disabled).toBe(false);
  });

  it('pins: two that share a name say their module, in the list and in the collapsed menu', () => {
    const { el, host, render, flyout } = setup((h) => {
      h.rail.set(false);
      h.pins.set(['stock', 'kprod']);
      h.modules.set({ stock: 'المخزون' });
    });
    const names = (root: Element, attribute: string) => [...root.querySelectorAll(`[${attribute}]`)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim());
    expect(names(el, 'data-pin-nav-id')).toEqual(['الأرصدة · المخزون', 'الإنتاج']);
    host.rail.set(true);
    render();
    el.querySelector<HTMLButtonElement>('[data-testid="sb-rail-pins"]')!.click();
    render();
    expect(names(flyout()!, 'data-flyout-nav-id')).toEqual(['الأرصدة · المخزون', 'الإنتاج']);
  });

  it('rail: «المثبّتة» is a button that opens the pinned pages with their counts; Escape gives it the focus back', async () => {
    const { fixture, el, host, render, flyout } = setup();
    const button = () => el.querySelector<HTMLButtonElement>('[data-testid="sb-rail-pins"]');
    expect(button()).toBeNull(); // nothing is pinned
    host.pins.set(['stockentries', 'kprod']);
    render();
    expect(button()!.textContent!.trim()).toBe('المثبّتة');
    button()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    render();
    await fixture.whenStable();
    expect(button()!.getAttribute('aria-expanded')).toBe('true');
    expect(el.querySelector('#sb-flyout-title')!.textContent).toBe('المثبّتة');
    expect([...flyout()!.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent!.trim())).toEqual(['حركات المخزون3', 'الإنتاج']);
    expect((document.activeElement as HTMLElement).getAttribute('data-flyout-nav-id')).toBe('stockentries');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    render();
    expect(flyout()).toBeNull();
    expect(document.activeElement).toBe(button());
    host.rail.set(false);
    render();
    expect(button()).toBeNull(); // the open menu lists them itself
  });

  describe('collapsed: the pin buttons in the lists', () => {
    const pin = (root: HTMLElement, id: string) => root.querySelector(`[data-flyout-nav-id="${id}"]`)!.parentElement!.querySelector<HTMLButtonElement>('ams-pin-button button')!;
    const name = (button: HTMLElement) => button.getAttribute('aria-label');

    it('a module\'s list pins and unpins its pages, with the open menu\'s labels, and stays open', () => {
      const { host, mod, render, flyout } = setup();
      mod('kit').focus();
      render();
      expect(name(pin(flyout()!, 'kprod'))).toBe('تثبيت الإنتاج');
      expect(pin(flyout()!, 'kprod').getAttribute('aria-checked')).toBe('false');
      pin(flyout()!, 'kprod').focus();
      pin(flyout()!, 'kprod').click();
      expect(host.pinned).toEqual(['kprod']);
      host.pins.set(['kprod']);
      render();
      expect(name(pin(flyout()!, 'kprod'))).toBe('إلغاء تثبيت الإنتاج');
      expect(pin(flyout()!, 'kprod').getAttribute('aria-checked')).toBe('true');
      expect(document.activeElement).toBe(pin(flyout()!, 'kprod'));
      host.pins.set(['a', 'b', 'c', 'd', 'kprod']);
      render();
      expect(pin(flyout()!, 'kmeals').disabled).toBe(true);
      expect(name(pin(flyout()!, 'kmeals'))).toBe('تثبيت الوجبات (الحد 5 صفحات)');
      expect(pin(flyout()!, 'kprod').disabled).toBe(false);
    });

    it('from a pin button the arrows go on to the next page, and Escape gives the focus back to the module', () => {
      const { mod, render, flyout } = setup();
      mod('kit').focus();
      render();
      pin(flyout()!, 'kprod').focus();
      pin(flyout()!, 'kprod').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      expect((document.activeElement as HTMLElement).getAttribute('data-flyout-nav-id')).toBe('kmeals');
      pin(flyout()!, 'kprod').focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      render();
      expect(flyout()).toBeNull();
      expect(document.activeElement).toBe(mod('kit'));
    });

    it('lifting a finger off the list does not close it, as leaving it with the mouse does', () => {
      vi.useFakeTimers();
      const { mod, render, flyout } = setup();
      mod('kit').focus();
      render();
      const leave = (pointerType: string) => {
        flyout()!.dispatchEvent(new PointerEvent('pointerleave', { pointerType }));
        vi.advanceTimersByTime(300);
        render();
      };
      leave('touch');
      expect(flyout()).not.toBeNull();
      leave('mouse');
      expect(flyout()).toBeNull();
    });

    it('«المثبّتة»: unpinning keeps the list open with the focus on the next pin; the last one closes it', () => {
      const { el, host, render, flyout } = setup((h) => h.pins.set(['stock', 'kprod']));
      el.querySelector<HTMLButtonElement>('[data-testid="sb-rail-pins"]')!.focus();
      render();
      const unpin = (id: string, left: readonly string[]) => {
        pin(flyout()!, id).focus();
        pin(flyout()!, id).click();
        host.pins.set(left);
        render();
      };
      unpin('stock', ['kprod']);
      expect(host.pinned).toEqual(['stock']);
      expect(document.activeElement).toBe(pin(flyout()!, 'kprod'));
      unpin('kprod', []);
      expect(flyout()).toBeNull();
      expect((document.activeElement as HTMLElement).getAttribute('data-nav-id')).toBe('home');
    });
  });

  it('resize: a width is kept inside the limits; anything else gives the default', () => {
    expect(clampSidebarWidth(300)).toBe(300);
    expect(clampSidebarWidth(50)).toBe(SIDEBAR_MIN);
    expect(clampSidebarWidth(9000)).toBe(SIDEBAR_MAX);
    expect(clampSidebarWidth('300')).toBe(SIDEBAR_DEFAULT);
    expect(clampSidebarWidth(null)).toBe(SIDEBAR_DEFAULT);
    expect(clampSidebarWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT);
  });

  it('resize: the rail has no edge to drag and keeps its own width', () => {
    const { el } = setup((h) => h.width.set(320));
    expect(el.querySelector('[data-testid="sb-resize"]')).toBeNull();
    expect(el.querySelector<HTMLElement>('app-sidebar')!.style.width).toBe('');
  });

  it('resize: expanded, the sidebar takes the chosen width and the arrow keys move its edge', () => {
    const { el, host, render } = setup((h) => {
      h.rail.set(false);
      h.width.set(300);
    });
    const sidebar = el.querySelector<HTMLElement>('app-sidebar')!;
    sidebar.style.direction = 'rtl';
    const edge = el.querySelector<HTMLElement>('[data-testid="sb-resize"]')!;
    expect(sidebar.style.width).toBe('300px');
    expect(edge.getAttribute('aria-valuenow')).toBe('300');
    const key = (k: string) => edge.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowLeft');
    key('ArrowRight');
    key('End');
    key('Home');
    key('Enter');
    expect(host.widths).toEqual([316, 284, SIDEBAR_MAX, SIDEBAR_MIN]);
    host.width.set(SIDEBAR_MAX);
    render();
    key('ArrowLeft');
    expect(host.widths.length).toBe(4);
  });

  it('resize: dragging the edge follows the pointer and emits once, when the drag ends', () => {
    const { el, host, render } = setup((h) => h.rail.set(false));
    const sidebar = el.querySelector<HTMLElement>('app-sidebar')!;
    sidebar.style.direction = 'rtl';
    const edge = el.querySelector<HTMLElement>('[data-testid="sb-resize"]')!;
    const pointer = (type: string, clientX: number) => edge.dispatchEvent(new MouseEvent(type, { clientX, button: 0, bubbles: true, cancelable: true }));
    pointer('pointermove', 600);
    render();
    expect(sidebar.style.width).toBe(SIDEBAR_DEFAULT + 'px');
    pointer('pointerdown', 746);
    pointer('pointermove', 702);
    render();
    expect(sidebar.style.width).toBe('300px');
    expect(edge.classList.contains('sb__resize--on')).toBe(true);
    pointer('pointermove', 100);
    render();
    expect(sidebar.style.width).toBe(SIDEBAR_MAX + 'px');
    expect(host.widths).toEqual([]);
    pointer('pointerup', 100);
    render();
    expect(host.widths).toEqual([SIDEBAR_MAX]);
    expect(edge.classList.contains('sb__resize--on')).toBe(false);
  });
});
