import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AmsOpener } from './opener';

@Component({
  imports: [AmsOpener],
  template: `<ams-opener [disabled]="off()" [expanded]="open()" hover="عدس أصفر" testId="open-item" (click)="pressed.set(pressed() + 1)">عدس أصفر</ams-opener>`,
})
class Host {
  readonly off = signal(false);
  readonly open = signal<boolean | null>(null);
  readonly pressed = signal(0);
}

describe('AmsOpener', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('[data-testid="open-item"]') as HTMLButtonElement;
    return { fixture, button };
  };

  it('is a real button that opens what the page says', () => {
    const { fixture, button } = setup();
    expect(button.localName).toBe('button');
    expect(button.textContent?.trim()).toBe('عدس أصفر');
    expect(button.title).toBe('عدس أصفر');
    button.click();
    expect(fixture.componentInstance.pressed()).toBe(1);
  });

  it('says whether the part under it is open, only when it opens one', () => {
    const { fixture, button } = setup();
    expect(button.hasAttribute('aria-expanded')).toBe(false);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('does nothing while it is off', () => {
    const { fixture, button } = setup();
    fixture.componentInstance.off.set(true);
    fixture.detectChanges();
    button.click();
    expect(fixture.componentInstance.pressed()).toBe(0);
  });
});
