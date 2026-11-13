import { AfterViewInit, Directive, ElementRef, OnDestroy, inject } from '@angular/core';

/**
 * RVF-LOW (W9): a `role="radiogroup"` is ONE tab stop. The checked radio (`aria-checked="true"`, else the first enabled one)
 * takes `tabindex="0"`, the others `-1`; the arrow keys move to the next / previous enabled radio and select it (a click),
 * with the RTL mapping `ui/tabs` uses (←  next, → previous; ↓ next, ↑ previous), plus Home / End.
 *
 * Put it on the radiogroup element itself: `<div role="radiogroup" amsRovingRadio>`. The radios are its descendants with
 * `role="radio"`; the group is re-read whenever its radios or their `aria-checked` / `disabled` change.
 */
@Directive({
  selector: '[amsRovingRadio]',
  host: { '(keydown)': 'onKey($event)' },
})
export class AmsRovingRadio implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private observer: MutationObserver | null = null;

  ngAfterViewInit(): void {
    this.sync();
    if (typeof MutationObserver === 'undefined') return;
    this.observer = new MutationObserver(() => this.sync());
    this.observer.observe(this.host.nativeElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'disabled'] });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }

  private radios(): HTMLElement[] {
    return [...this.host.nativeElement.querySelectorAll<HTMLElement>('[role="radio"]')];
  }

  private static enabled(el: HTMLElement): boolean {
    return !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';
  }

  /** One tab stop: the checked radio, else the first enabled one. */
  private sync(): void {
    const radios = this.radios();
    const stop = radios.find((r) => r.getAttribute('aria-checked') === 'true' && AmsRovingRadio.enabled(r)) ?? radios.find((r) => AmsRovingRadio.enabled(r));
    for (const r of radios) {
      const want = r === stop ? '0' : '-1';
      if (r.getAttribute('tabindex') !== want) r.setAttribute('tabindex', want);
    }
  }

  protected onKey(event: KeyboardEvent): void {
    const radios = this.radios().filter((r) => AmsRovingRadio.enabled(r));
    const current = radios.indexOf(event.target as HTMLElement);
    if (current < 0 || radios.length === 0) return;
    const count = radios.length;
    let next = -1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = (current + 1) % count;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = (current - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next < 0) return;
    event.preventDefault();
    const target = radios[next];
    target.focus();
    target.click();
  }
}
