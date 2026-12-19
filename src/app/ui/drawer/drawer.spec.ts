import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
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
