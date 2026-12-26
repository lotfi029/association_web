import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AmsDrawer, DrawerChip } from './drawer';

@Component({
  imports: [AmsDrawer],
  template: `<ams-drawer sizeKey="plain" [open]="true" title="نافذة"><p class="body">المحتوى</p></ams-drawer>`,
})
class PlainHost {}

@Component({
  imports: [AmsDrawer],
  template: `
    <ams-drawer sizeKey="band" [open]="true" title="شراء مواد" [chips]="chips()" [meta]="meta()">
      <p class="body">المحتوى</p>
      <b amsDrawerFigure class="fig">−2,500.00</b>
      <div amsDrawerFoot><button type="button" class="post">ترحيل</button></div>
    </ams-drawer>
  `,
})
class BandHost {
  readonly chips = signal<readonly DrawerChip[]>([
    { label: 'صرف', tone: 'danger' },
    { label: 'مسودة', tone: 'warning' },
    { label: 'لم تُرحَّل بعد' },
  ]);
  readonly meta = signal<string | null>('EXP-1 · 18/12/2026');
}

@Component({
  imports: [AmsDrawer],
  template: `<ams-drawer sizeKey="line" [open]="true" title="شراء مواد" [chips]="chips" meta="EXP-1" [lineOnPhone]="true"><p>المحتوى</p></ams-drawer>`,
})
class LineHost {
  readonly chips: readonly DrawerChip[] = [{ label: 'مُرحّل', tone: 'success' }];
}

/** FRD: the header band is opt-in - a caller with none of the new inputs renders exactly as before. */
describe('AmsDrawer header band (FRD)', () => {
  it('a caller with no new inputs keeps the plain header: one h2, no band, no chips, no footer', () => {
    const fixture = TestBed.createComponent(PlainHost);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const head = el.querySelector('.ams-drawer__head')!;
    expect(head.classList.contains('ams-drawer__head--band')).toBe(false);
    expect(head.querySelector('h2')?.textContent).toBe('نافذة');
    expect(head.querySelector('.ams-drawer__titles')).toBeNull();
    expect(el.querySelector('[data-testid="drawer-chips"]')).toBeNull();
    expect(el.querySelector('.ams-drawer__foot')?.children.length).toBe(0);
    expect(el.querySelector('.body')).not.toBeNull();
  });

  it('chips, meta, the figure and the footer render in their places', () => {
    const fixture = TestBed.createComponent(BandHost);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const head = el.querySelector('.ams-drawer__head')!;
    expect(head.classList.contains('ams-drawer__head--band')).toBe(true);
    expect([...head.querySelectorAll('.ams-pill')].map((p) => p.textContent?.trim())).toEqual(['صرف', 'مسودة', 'لم تُرحَّل بعد']);
    expect(head.querySelector('[data-testid="drawer-meta"]')?.textContent).toBe('EXP-1 · 18/12/2026');
    expect(head.querySelector('.ams-drawer__figure .fig')).not.toBeNull();
    expect(el.querySelector('.ams-drawer__foot .post')).not.toBeNull();
    expect(el.querySelector('.ams-drawer__body .post')).toBeNull();
    // the dialog is still named by the title
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(el.querySelector('#' + dialog.getAttribute('aria-labelledby'))?.textContent).toBe('شراء مواد');
  });

  it('`lineOnPhone`: only the title on a phone, the whole band on a wider screen', () => {
    const at = (width: number) => {
      vi.stubGlobal('innerWidth', width);
      const fixture = TestBed.createComponent(LineHost);
      fixture.detectChanges();
      const head = (fixture.nativeElement as HTMLElement).querySelector('.ams-drawer__head')!;
      return { line: head.classList.contains('ams-drawer__head--line'), title: head.querySelector('h2')?.textContent, chips: head.querySelectorAll('.ams-pill').length, meta: !!head.querySelector('[data-testid="drawer-meta"]') };
    };
    expect(at(390)).toEqual({ line: true, title: 'شراء مواد', chips: 0, meta: false });
    expect(at(1440)).toEqual({ line: false, title: 'شراء مواد', chips: 1, meta: true });
    vi.unstubAllGlobals();
  });
});
