import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AmsSettingsCard } from './settings-card';

@Component({
  imports: [AmsSettingsCard],
  template: `
    <ams-settings-card
      heading="بيانات الجمعية"
      saveLabel="حفظ بيانات الجمعية"
      [canEdit]="canEdit()"
      [changed]="changed()"
      [saving]="saving()"
      [error]="error()"
      (saved)="saves = saves + 1"
    >
      <p id="fields">الحقول</p>
    </ams-settings-card>
  `,
})
class Host {
  readonly canEdit = signal(true);
  readonly changed = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  saves = 0;
}

function setup(init?: (h: Host) => void) {
  const fixture = TestBed.createComponent(Host);
  init?.(fixture.componentInstance);
  fixture.detectChanges();
  const el: HTMLElement = fixture.nativeElement;
  return { fixture, el, host: fixture.componentInstance, button: el.querySelector<HTMLButtonElement>('[data-testid="settings-save"] button') };
}

describe('AmsSettingsCard', () => {
  it('has one save button that names the group', () => {
    const { el, host, button } = setup();
    expect(el.querySelectorAll('button').length).toBe(1);
    expect(button!.textContent!.trim()).toBe('حفظ بيانات الجمعية');
    button!.click();
    expect(host.saves).toBe(1);
  });

  it('does not save when nothing changed or a save is running, even from a click on its host', () => {
    for (const init of [(h: Host) => h.changed.set(false), (h: Host) => h.saving.set(true)]) {
      const { el, host, button } = setup(init);
      expect(button!.disabled).toBe(true);
      el.querySelector<HTMLElement>('[data-testid="settings-save"]')!.click();
      expect(host.saves).toBe(0);
    }
  });

  it('shows why a save was refused', () => {
    const { el } = setup((h) => h.error.set('الاسم مطلوب.'));
    expect(el.querySelector('[role="alert"]')!.textContent).toBe('الاسم مطلوب.');
  });

  it('has no button for a reader', () => {
    const { el, button } = setup((h) => h.canEdit.set(false));
    expect(button).toBeNull();
    expect(el.querySelector('#fields')).not.toBeNull();
  });

  describe('«تم الحفظ»', () => {
    afterEach(() => vi.useRealTimers());

    /** Presses save and answers it: with the server's sentence, or with none. */
    function saveOnce(refusal = '') {
      vi.useFakeTimers();
      const s = setup();
      s.host.saving.set(true);
      s.fixture.detectChanges();
      s.host.error.set(refusal);
      s.host.changed.set(!!refusal);
      s.host.saving.set(false);
      s.fixture.detectChanges();
      return { ...s, said: () => s.el.querySelector('[role="status"]')!.textContent!.trim() };
    }

    it('is said after a save, and goes away by itself', () => {
      const { fixture, said } = saveOnce();
      expect(said()).toBe('تم الحفظ');
      vi.advanceTimersByTime(5000);
      fixture.detectChanges();
      expect(said()).toBe('');
    });

    it('is not said before a save, nor after a refused one', () => {
      expect(setup().el.querySelector('[role="status"]')!.textContent!.trim()).toBe('');
      expect(saveOnce('الاسم مطلوب.').said()).toBe('');
    });

    it('makes room as soon as something is changed again', () => {
      const { fixture, host, el, said } = saveOnce();
      host.changed.set(true);
      fixture.detectChanges();
      expect(said()).toBe('');
      expect(el.textContent).toContain('لم تُحفظ التغييرات بعد.');
    });
  });
});