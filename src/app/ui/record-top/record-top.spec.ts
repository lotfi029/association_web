import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { AmsRecordTop } from './record-top';

@Component({
  imports: [AmsRecordTop],
  template: `
    <ams-record-top [heading]="name()" backLabel="الأصناف" backLink="/inventory/items" [backQuery]="{ tab: 'all' }">
      <span recordStatus id="status">نشط</span>
      <span recordMeta id="code">ITM-0012</span>
      @if (canBuy()) {
        <button recordMain type="button" id="buy">شراء</button>
      }
      <button recordActions type="button" id="edit">تعديل</button>
    </ams-record-top>
  `,
})
class Host {
  readonly name = signal('عدس أصفر');
  readonly canBuy = signal(true);
}

function setup() {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('AmsRecordTop', () => {
  it('shows the way back, the name, the status, the line under it and the actions', () => {
    const { el } = setup();
    expect(el.querySelector('[data-testid="record-back"]')!.getAttribute('href')).toBe('/inventory/items?tab=all');
    expect(el.querySelector('[aria-current="page"]')!.textContent).toBe('عدس أصفر');
    expect(el.querySelector('h1')!.textContent).toBe('عدس أصفر');
    expect(el.querySelector('.ams-top__title #status')).not.toBeNull();
    expect(el.querySelector('.ams-top__meta #code')).not.toBeNull();
    expect(el.querySelector('.ams-top__main #buy')).not.toBeNull();
    expect(el.querySelector('.ams-top__actions > #edit')).not.toBeNull();
  });

  it('shows «—» while the name loads, and leaves the main button place empty without the permission', () => {
    const { fixture, el } = setup();
    fixture.componentInstance.name.set('');
    fixture.componentInstance.canBuy.set(false);
    fixture.detectChanges();
    expect(el.querySelector('h1')!.textContent).toBe('—');
    expect(el.querySelector('.ams-top__main')!.matches(':empty')).toBe(true);
  });
});
