import { TestBed } from '@angular/core/testing';
import { AmsPrintPage } from './print-page';

describe('AmsPrintPage', () => {
  /** `styles/_print.scss` hides what is only for paper; a component spec does not load the global sheet. */
  let sheet: HTMLStyleElement;
  beforeEach(() => {
    sheet = document.createElement('style');
    sheet.textContent = '.print-only { display: none; }';
    document.head.prepend(sheet);
  });
  afterEach(() => sheet.remove());

  it('the letterhead and the signature lines are not on screen', () => {
    const f = TestBed.createComponent(AmsPrintPage);
    f.componentRef.setInput('title', 'أمر إنتاج');
    f.componentRef.setInput('signatures', ['مدير المطبخ', 'أمين المخزن']);
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    document.body.append(host);
    const signs = host.querySelector<HTMLElement>('.ams-print__signs')!;
    expect(signs.textContent).toContain('مدير المطبخ: ____');
    expect([...host.querySelectorAll('.print-only')].map((e) => getComputedStyle(e).display)).toEqual(['none', 'none', 'none']);
  });
});
