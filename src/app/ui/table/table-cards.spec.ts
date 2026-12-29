import { ApplicationRef, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AmsTableCards } from './table-cards';

@Component({
  imports: [AmsTableCards],
  template: `
    <div>
      <table amsCards>
        <thead><tr><th>الصنف</th><th>الكمية</th><th></th></tr></thead>
        <tbody>
          <tr><td>أرز</td><td>5</td><td><button type="button">إزالة</button></td></tr>
          <tr><td colspan="3">لا شيء بعد.</td></tr>
        </tbody>
      </table>
    </div>
  `,
})
class Host {}

describe('a table written by hand', () => {
  let resized: () => void;
  let room = 400;
  beforeEach(() => {
    room = 400;
    vi.stubGlobal('ResizeObserver', class {
      constructor(said: () => void) {
        resized = said;
      }
      readonly observe = vi.fn();
      readonly disconnect = vi.fn();
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => Math.max(room, 520));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is cards while its room is narrower than it needs, a table with enough, and always one on paper', () => {
    const fixture = TestBed.createComponent(Host);
    const tick = () => TestBed.inject(ApplicationRef).tick();
    tick();
    const table = (fixture.nativeElement as HTMLElement).querySelector('table')!;
    const cards = () => table.classList.contains('ams-cards');
    expect(cards()).toBe(true);
    window.dispatchEvent(new Event('beforeprint'));
    expect(cards()).toBe(false);
    window.dispatchEvent(new Event('afterprint'));
    tick();
    expect(cards()).toBe(true);
    room = 520;
    resized();
    tick();
    expect(cards()).toBe(false);
  });

  it('a cell says the title of its column; the name of the row, a button and a line across say none', () => {
    const fixture = TestBed.createComponent(Host);
    TestBed.inject(ApplicationRef).tick();
    const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll('td')];
    expect(cells.map((c) => c.dataset['label'])).toEqual([undefined, 'الكمية', undefined, undefined]);
  });

  it('with a table\'s room on a desktop its long texts are cut first, and say themselves whole; only then is it cards', () => {
    let needs = 900; // what the table takes with its texts cut
    vi.stubGlobal('innerWidth', 1366);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 1000);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('ams-fits--cut') ? needs : 1600;
    });
    const table = () => {
      const fixture = TestBed.createComponent(Host);
      TestBed.inject(ApplicationRef).tick();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('table')!;
    };
    const cut = table();
    expect([cut.classList.contains('ams-fits--cut'), cut.classList.contains('ams-cards'), cut.querySelector('td')!.title === cut.querySelector('td')!.textContent!.trim()]).toEqual([true, false, true]);
    needs = 1100;
    const cards = table();
    expect([cards.classList.contains('ams-fits--cut'), cards.classList.contains('ams-cards')]).toEqual([false, true]);
    vi.unstubAllGlobals();
  });
});
