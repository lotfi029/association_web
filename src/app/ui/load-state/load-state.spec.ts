import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmsLoadError, AmsLoading } from './load-state';

@Component({
  imports: [AmsLoadError],
  template: `
    <ams-load-error id="plain" message="تعذّر تحميل الأصناف." (retried)="retries.set(retries() + 1)" />
    <ams-load-error id="server" message="لا تملك صلاحية عرض الأصناف." hint="" />
  `,
})
class Host {
  readonly retries = signal(0);
}

describe('AmsLoading', () => {
  it('stands in the room of the rows that will come: the words over them, or in place of the first', () => {
    const fixture = TestBed.createComponent(AmsLoading);
    const heights = (rows: number | null, head: number) => {
      fixture.componentRef.setInput('rows', rows);
      fixture.componentRef.setInput('rowHeight', 56);
      fixture.componentRef.setInput('head', head);
      fixture.detectChanges();
      return [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('p, li')].map((e) => e.style.height);
    };
    expect(heights(3, 42)).toEqual(['42px', '56px', '56px', '56px']);
    expect(heights(3, 0)).toEqual(['56px', '56px', '56px']);
    expect(heights(null, 0)).toEqual(['', '', '', '']);
  });
});

describe('AmsLoadError', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { host: fixture.componentInstance, part: (id: string) => el.querySelector<HTMLElement>('#' + id)! };
  }

  it('says what failed and what to do, and offers a retry', () => {
    const { host, part } = setup();
    expect(part('plain').querySelector('strong')!.textContent).toBe('تعذّر تحميل الأصناف.');
    expect(part('plain').querySelector('p')!.textContent).toBe('تحقق من الاتصال، ثم حاول مرة أخرى.');
    part('plain').querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    expect(host.retries()).toBe(1);
  });

  it('adds nothing under the server\'s own sentence, and still offers a retry', () => {
    const { part } = setup();
    expect(part('server').querySelector('strong')!.textContent).toBe('لا تملك صلاحية عرض الأصناف.');
    expect(part('server').querySelector('p')).toBeNull();
    expect(part('server').querySelector('[data-testid="load-retry"]')).not.toBeNull();
  });
});
