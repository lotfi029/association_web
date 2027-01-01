import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onDevice } from '@util/apple-device.fixture';
import { MemberForm } from './member-form';
import { emptyMember } from './member-form-model';

const words = (e: Element | null | undefined): string => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('MemberForm: the national id belongs to another family', () => {
  let phone: ReturnType<typeof onDevice>;
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));
  afterEach(() => {
    phone.restore();
    vi.unstubAllGlobals();
  });

  const conflict = (fromHomeScreen: boolean): HTMLElement => {
    phone = onDevice('iPhone', { fromHomeScreen });
    const fixture = TestBed.createComponent(MemberForm);
    fixture.componentRef.setInput('draft', emptyMember());
    fixture.componentRef.setInput('rules', { mode: 'add', head: false });
    fixture.componentRef.setInput('conflict', { detail: 'الرقم مسجَّل.', familyNumber: 'FAM_1', familyId: 'f1', canOpen: true });
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('[data-testid="nid-conflict"]')!;
  };

  it('its file opens in its own tab, so the form is not lost', () => {
    const at = conflict(false);
    expect(words(at)).toBe('الرقم مسجَّل. فتح المستفيد FAM_1');
    expect([at.querySelector('a')!.getAttribute('href'), at.querySelector('a')!.getAttribute('target')]).toEqual(['/beneficiaries/f1', '_blank']);
  });

  it('in the app on the home screen of an iPhone, which has no tabs, it is only named', () => {
    const at = conflict(true);
    expect([words(at), at.querySelector('a')]).toEqual(['الرقم مسجَّل. المستفيد FAM_1', null]);
  });
});
