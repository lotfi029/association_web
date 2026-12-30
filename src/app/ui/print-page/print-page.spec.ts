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

  it('who hands over and who receives each have a place for the name and for the signature, on paper only', () => {
    const f = TestBed.createComponent(AmsPrintPage);
    f.componentRef.setInput('signers', ['سلَّم', 'استلم']);
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    document.body.append(host);
    const places = [...host.querySelectorAll<HTMLElement>('.ams-print__signer')];
    expect(places.map((p) => p.textContent.replace(/[\s_]+/g, ' ').trim())).toEqual(['سلَّم الاسم: التوقيع:', 'استلم الاسم: التوقيع:']);
    expect(getComputedStyle(host.querySelector('.ams-print__signers')!).display).toBe('none');
  });

  const page = (report?: boolean): HTMLElement => {
    const f = TestBed.createComponent(AmsPrintPage);
    f.componentRef.setInput('title', 'أمر إنتاج');
    if (report !== undefined) f.componentRef.setInput('report', report);
    f.detectChanges();
    document.body.append(f.nativeElement as HTMLElement);
    return f.nativeElement as HTMLElement;
  };
  const sides = (host: HTMLElement) => [...host.querySelectorAll('.ams-print__side')].map((s) => [...s.children].map((l) => l.textContent));
  const LINES = [
    ['وزارة التضامن الاجتماعي', 'جمعية رواد للأعمال الخيرية', 'المشهرة برقم ٢١٥٧ لسنة ٢٠١٤'],
    ['The Ministry of Social Solidarity', 'Rowad for Charitable Works', 'Registered with No. 2157 for the year 2014'],
  ];

  it('a document has the logo between the Arabic and the English lines', () => {
    const host = page();
    const heading = [...host.querySelector('.ams-print__lh')!.children];
    expect(heading.map((e) => e.tagName)).toEqual(['DIV', 'IMG', 'DIV']);
    expect(heading[1].getAttribute('src')).toBe('brand/rowad-letterhead.png');
    expect(sides(host)).toEqual(LINES);
  });

  it('a report has no logo in its heading, and still has the Arabic and the English lines', () => {
    const host = page(true);
    expect(host.querySelector('.ams-print__head img')).toBeNull();
    expect(sides(host)).toEqual(LINES);
  });

  it.each([false, true])('the watermark is a drawing without words that a screen reader passes over, on paper only (report: %s)', (report) => {
    const mark = page(report).querySelector<HTMLElement>('.ams-print__sheet')!;
    const drawing = mark.querySelector('svg')!;
    expect([drawing.getAttribute('width'), drawing.getAttribute('height')]).toEqual(['370', '674']);
    expect(mark.textContent.trim()).toBe('');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(getComputedStyle(mark).display).toBe('none');
  });
});
