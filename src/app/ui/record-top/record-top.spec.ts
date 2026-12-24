import { Component, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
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

/** A form's page: it stops the way back while `typed`. */
@Component({
  imports: [AmsRecordTop],
  template: `<ams-record-top heading="صنف جديد" backLabel="الأصناف" backLink="/inventory/items" (backPressed)="pressed($event)" />`,
})
class FormHost {
  typed = true;
  presses = 0;

  pressed(event: MouseEvent): void {
    this.presses++;
    if (!this.typed) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}

@Component({ template: '' })
class Blank {}

/** `host` with a real router; `press` presses its way back and says whether the browser was left to follow the link. */
function pressing<T>(host: Type<T>) {
  TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'inventory/items', component: Blank }])] });
  const fixture = TestBed.createComponent(host);
  fixture.detectChanges();
  const link = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="record-back"]')!;
  const press = async (keys: MouseEventInit = {}): Promise<boolean> => {
    let left = false;
    // The last to hear it: reads what was decided, then keeps the test's own page in place.
    const last = (e: Event): void => {
      left = !e.defaultPrevented;
      e.preventDefault();
    };
    window.addEventListener('click', last);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...keys }));
    window.removeEventListener('click', last);
    await fixture.whenStable();
    return left;
  };
  return { page: fixture.componentInstance, press, url: () => TestBed.inject(Router).url };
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

  it('links the name only when it is another record\'s, and goes back to a list with its filters', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AmsRecordTop);
    const el = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('heading', 'أسرة محمود');
    fixture.componentRef.setInput('backLabel', 'الأسر');
    fixture.componentRef.setInput('backLink', TestBed.inject(Router).parseUrl('/beneficiaries?f.status=Active&page=2'));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="record-back"]')!.getAttribute('href')).toBe('/beneficiaries?f.status=Active&page=2');
    expect(el.querySelector('[data-testid="record-name-link"]')).toBeNull();
    fixture.componentRef.setInput('headingLink', '/beneficiaries/1/needs');
    fixture.detectChanges();
    expect(el.querySelector('h1')!.textContent).toBe('أسرة محمود');
    expect(el.querySelector('[data-testid="record-name-link"]')!.getAttribute('href')).toBe('/beneficiaries/1/needs');
  });

  it('says the way back was pressed before the router acts, so a form can stop it', async () => {
    const { page, press, url } = pressing(FormHost);
    expect(await press()).toBe(false);
    expect(page.presses).toBe(1);
    expect(url()).toBe('/');
    page.typed = false;
    await press();
    expect(page.presses).toBe(2);
    expect(url()).toBe('/inventory/items');
  });

  it('goes back as any link when nobody listens', async () => {
    const { press, url } = pressing(Host);
    await press();
    expect(url()).toBe('/inventory/items?tab=all');
  });

  it('leaves a press that opens another tab or window to the browser, without asking the page', async () => {
    const { page, press, url } = pressing(FormHost);
    for (const keys of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) expect(await press(keys), JSON.stringify(keys)).toBe(true);
    expect(page.presses).toBe(0);
    expect(url()).toBe('/');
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
