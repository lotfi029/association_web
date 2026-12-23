import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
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
  return { el, host: fixture.componentInstance, button: el.querySelector<HTMLButtonElement>('[data-testid="settings-save"] button') };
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
});
