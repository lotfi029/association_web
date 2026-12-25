import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { AmsSavedViews, SavedView, normalizeViewQuery } from './saved-views';

@Component({
  imports: [AmsSavedViews],
  template: `<ams-saved-views [views]="views" [counts]="counts()" [current]="current()" [storageKey]="key()" (picked)="picked.push($event)" (viewsChanged)="changed = $event" />`,
})
class Host {
  readonly views: readonly SavedView[] = [
    { id: 'act', label: 'تحتاج إجراء', query: 'needsAction=true' },
    { id: 'all', label: 'كل الحركات', query: '' },
  ];
  readonly counts = signal<Record<string, number | null>>({ act: 2, all: 248 });
  readonly current = signal('');
  readonly key = signal<string | null>('ams.views.emp-1.ftx.register');
  readonly picked: string[] = [];
  changed: readonly SavedView[] = [];
}

const settle = async (f: { detectChanges(): void; whenStable(): Promise<unknown> }) => {
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
};

describe('ams-saved-views (FRD)', () => {
  afterEach(() => {
    localStorage.clear();
    document.body.querySelectorAll('[role="dialog"]').forEach((e) => e.remove());
  });

  it('emits the views only when they differ from the fixed ones the page starts with (FRD review R7)', async () => {
    let emits = 0;
    const f = TestBed.createComponent(Host);
    f.componentInstance.changed = [];
    f.debugElement.children[0].componentInstance.viewsChanged.subscribe(() => emits++);
    await settle(f);
    expect(emits).toBe(0);
    localStorage.setItem('ams.views.emp-2.ftx.register', JSON.stringify([{ id: 'own-1', label: 'خاصتي', query: 'status=Draft' }]));
    f.componentInstance.key.set('ams.views.emp-2.ftx.register');
    await settle(f);
    expect(emits).toBe(1);
    expect(f.componentInstance.changed.map((v) => v.id)).toEqual(['act', 'all', 'own-1']);
  });

  it('normalizes a query string: keys sorted, empty values dropped', () => {
    expect(normalizeViewQuery('?type=Income&from=&status=Draft')).toBe('status=Draft&type=Income');
  });

  it('shows the fixed views with counts, highlights the active one and emits a pick', async () => {
    const f = TestBed.createComponent(Host);
    await settle(f);
    const el: HTMLElement = f.nativeElement;
    const views = [...el.querySelectorAll<HTMLButtonElement>('button[data-view]')];
    expect(views.map((v) => v.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['تحتاج إجراء 2', 'كل الحركات 248']);
    expect(views[1].getAttribute('aria-pressed')).toBe('true');
    f.componentInstance.current.set('needsAction=true');
    await settle(f);
    expect(views[0].getAttribute('aria-pressed')).toBe('true');
    views[1].click();
    expect(f.componentInstance.picked).toEqual(['']);
  });

  it('saves the current filters under a name, per key, as query strings only; renames and deletes it', async () => {
    const f = TestBed.createComponent(Host);
    document.body.append(f.nativeElement);
    f.componentInstance.current.set('type=Expense&fundId=f1');
    await settle(f);
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="view-save"]')!.click();
    await settle(f);
    const input = document.querySelector<HTMLInputElement>('[data-testid="view-name-dialog"] input')!;
    input.value = 'مصروفات الصندوق';
    input.dispatchEvent(new Event('input'));
    await settle(f);
    document.querySelector<HTMLElement>('[data-testid="view-name-dialog"] [data-testid="dialog-save"] button')!.click();
    await settle(f);
    const stored = JSON.parse(localStorage.getItem('ams.views.emp-1.ftx.register')!);
    expect(stored).toEqual([{ id: stored[0].id, label: 'مصروفات الصندوق', query: 'fundId=f1&type=Expense' }]);
    expect(f.componentInstance.changed.map((v) => v.label)).toEqual(['تحتاج إجراء', 'كل الحركات', 'مصروفات الصندوق']);
    // another user (another key) does not see it
    f.componentInstance.key.set('ams.views.emp-2.ftx.register');
    await settle(f);
    expect(f.componentInstance.changed.length).toBe(2);
    f.componentInstance.key.set('ams.views.emp-1.ftx.register');
    await settle(f);
    const el: HTMLElement = f.nativeElement;
    el.querySelector<HTMLButtonElement>('.ams-views__more')!.click();
    await settle(f);
    el.querySelector<HTMLButtonElement>('[data-testid="view-delete"]')!.click();
    await settle(f);
    expect(JSON.parse(localStorage.getItem('ams.views.emp-1.ftx.register')!)).toEqual([]);
  });

  it("an own view's menu closes on Escape (focus back on its button) and on a press outside", async () => {
    localStorage.setItem('ams.views.emp-1.ftx.register', JSON.stringify([{ id: 'own-1', label: 'خاصتي', query: 'status=Draft' }]));
    const f = TestBed.createComponent(Host);
    const el: HTMLElement = f.nativeElement;
    document.body.append(el);
    await settle(f);
    const more = el.querySelector<HTMLButtonElement>('.ams-views__more')!;
    more.click();
    await settle(f);
    expect(el.querySelector('.ams-views__menu')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(f);
    expect(el.querySelector('.ams-views__menu')).toBeNull();
    expect(document.activeElement).toBe(more);
    more.click();
    await settle(f);
    expect(el.querySelector('.ams-views__menu')).not.toBeNull();
    document.body.click();
    await settle(f);
    expect(el.querySelector('.ams-views__menu')).toBeNull();
    el.remove();
  });

  it('without a key nothing can be saved', async () => {
    const f = TestBed.createComponent(Host);
    f.componentInstance.key.set(null);
    await settle(f);
    expect((f.nativeElement as HTMLElement).querySelector('[data-testid="view-save"]')).toBeNull();
  });
});
