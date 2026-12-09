import { Directive, ElementRef, afterRenderEffect, inject, input } from '@angular/core';

/**
 * KLF M1: a chart wider than its card scrolls sideways; this keeps the newest points (the inline end - the left in
 * RTL) in view on first render and whenever the points change. `key` is what changes with the data (e.g. the count).
 */
@Directive({ selector: '[amsScrollEnd]' })
export class AmsScrollEnd {
  readonly amsScrollEnd = input<unknown>(null);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterRenderEffect(() => {
      this.amsScrollEnd();
      const el = this.el.nativeElement;
      if (el.scrollWidth <= el.clientWidth) return;
      const rtl = getComputedStyle(el).direction === 'rtl';
      el.scrollLeft = rtl ? -(el.scrollWidth - el.clientWidth) : el.scrollWidth - el.clientWidth;
    });
  }
}
