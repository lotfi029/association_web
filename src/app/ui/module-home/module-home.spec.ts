import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AttentionItem } from '@ui/attention-list/attention-list';
import { AmsModuleHome } from './module-home';

const TASK: AttentionItem = { id: 'low', icon: 'box', title: '3 أصناف تحت حد الطلب', meta: 'عدس أصفر', actions: [{ id: 'buy', label: 'شراء', variant: 'primary' }] };

@Component({
  imports: [AmsModuleHome],
  template: `
    <ams-module-home
      heading="المخزون"
      [tasks]="tasks()"
      [loading]="loading()"
      [failed]="failed()"
      (acted)="said.push($event.item.id + ' ' + $event.action)"
      (retried)="said.push('retry')"
    >
      <button homeCreate type="button" id="create">مستند جديد</button>
      <p id="figure">27</p>
    </ams-module-home>
  `,
})
class Host {
  readonly tasks = signal<readonly AttentionItem[]>([TASK]);
  readonly loading = signal(false);
  readonly failed = signal(false);
  readonly said: string[] = [];
}

function setup(init?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  init?.(fixture.componentInstance);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
}

describe('AmsModuleHome', () => {
  it('shows the tasks before the figures, boxed and without an icon, and says what the user does', () => {
    const { el, host } = setup();
    expect([...el.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['المطلوب الآن', 'الأرقام']);
    expect(el.querySelector('.ams-attention--boxed')).not.toBeNull();
    expect(el.querySelector('.ams-attention__tile')).toBeNull();
    expect(el.querySelector('.ams-home__tiles #figure')).not.toBeNull();
    expect(el.querySelector('.ams-home__create #create')).not.toBeNull();
    el.querySelector<HTMLButtonElement>('.ams-attention__btn')!.click();
    expect(host.said).toEqual(['low buy']);
  });

  it('says when nothing is needed', () => {
    const { el } = setup((h) => h.tasks.set([]));
    expect(el.querySelector('[data-testid="home-tasks-none"]')!.textContent).toBe('لا شيء مطلوب الآن.');
  });

  it('loads only when it has no task to show', () => {
    expect(setup((h) => (h.tasks.set([]), h.loading.set(true))).el.querySelector('ams-loading')).not.toBeNull();
    expect(setup((h) => h.loading.set(true)).el.querySelector('ams-loading')).toBeNull();
  });

  it('offers a retry when the tasks fail', () => {
    const { el, host } = setup((h) => h.failed.set(true));
    el.querySelector<HTMLElement>('[data-testid="load-retry"] button')!.click();
    expect(host.said).toEqual(['retry']);
  });

  it('a page may name its tasks, count them, put its quick buttons before them and a note under them', () => {
    @Component({
      imports: [AmsModuleHome],
      template: `
        <ams-module-home heading="المطبخ" tasksHeading="بانتظار قرارك" [tasksCount]="7" figuresHeading="أرقام اليوم" [tasks]="[]" emptyText="لا شيء ينتظر قرارك الآن">
          <button homeQuick type="button" id="quick">بند جديد</button>
          <p homeNotes id="note">المعروض أهم 5.</p>
        </ams-module-home>
      `,
    })
    class Named {}
    const fixture = TestBed.createComponent(Named);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tasks = el.querySelector('[data-testid="home-tasks"]')!;
    expect([...el.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['بانتظار قرارك', 'أرقام اليوم']);
    expect(tasks.querySelector('.ams-card__head [data-testid="home-tasks-count"]')!.textContent).toBe('7');
    expect(tasks.querySelector('#note')).not.toBeNull();
    // Quick buttons, then the tasks.
    expect(el.querySelector('#quick')!.compareDocumentPosition(tasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tasks.contains(el.querySelector('#quick'))).toBe(false);
  });

  it('counts nothing unless the page gives a count, and names what failed', () => {
    const { el } = setup((h) => h.failed.set(true));
    expect(el.querySelector('[data-testid="home-tasks-count"]')).toBeNull();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('تعذّر تحميل المطلوب الآن.');
  });
});
