import { InteractivityChecker } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type Observable, NEVER, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { LookupSection } from './lookup-section';
import { SETTINGS_SECTIONS, sectionById } from './settings-sections';

const ROWS = [
  { id: 'a', nameAr: 'أيتام', isActive: true },
  { id: 'b', nameAr: 'أرامل', isActive: true },
];
const GOVERNORATE = { id: 'g', nameAr: 'الفيوم', isActive: true, sortOrder: 3, code: '23', needCategoryId: null };

describe('LookupSection', () => {
  let canUpdate: boolean;
  let list: () => Observable<unknown>;
  const read = vi.fn(() => list());
  const update = vi.fn<(id: string, body: object) => Observable<unknown>>(() => of(undefined));
  const updateCase = vi.fn<(kind: string, id: string, body: object) => Observable<unknown>>(() => of(undefined));

  beforeEach(() => {
    canUpdate = true;
    list = () => of(ROWS);
    read.mockClear();
    update.mockClear();
    updateCase.mockClear();
    // ams-table switches to cards on a narrow viewport; jsdom has no matchMedia.
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const usable = () => true;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: () => canUpdate } },
        { provide: BeneficiaryLookupsApiService, useValue: { caseTypes: read, updateCaseType: update } },
        { provide: CaseDataApiService, useValue: { adminList: () => of([GOVERNORATE]), update: updateCase } },
        { provide: FamilyLookupsApiService, useValue: {} },
        { provide: NeedsApiService, useValue: {} },
        { provide: InteractivityChecker, useValue: { isFocusable: usable, isTabbable: usable, isVisible: usable, isDisabled: () => false } },
      ],
    });
  });
  afterEach(() => document.querySelectorAll('[data-spec-host]').forEach((e) => e.remove()));

  async function show(section = 'ct') {
    const fixture = TestBed.createComponent(LookupSection);
    fixture.componentRef.setInput('section', sectionById(section));
    const el: HTMLElement = fixture.nativeElement;
    el.setAttribute('data-spec-host', '');
    document.body.append(el);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    };
    await settle();
    await settle();
    const button = (text: string, root: ParentNode = el) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
    return { el, settle, button, rows: () => [...el.querySelectorAll<HTMLElement>('[data-row-id]')], window: () => el.querySelector('[data-testid="drawer-window"]') };
  }

  it('the create button has the words of its section, and so has the window it opens', async () => {
    const { el, settle, window } = await show();
    const create = el.querySelector<HTMLButtonElement>('[data-testid="ben-settings-add-ct"] button')!;
    expect(create.textContent?.trim()).toBe('نوع حالة جديد');
    expect(el.querySelector('[data-testid="ben-settings-count"]')?.textContent).toBe('2 قيمة');
    create.click();
    await settle();
    expect(window()?.querySelector('h2')?.textContent?.trim()).toBe('نوع حالة جديد');
    expect(SETTINGS_SECTIONS.every((s) => /جديدة?$/.test(s.create))).toBe(true);
  });

  it('says it is loading, with no count, until the list is read', async () => {
    list = () => NEVER;
    const { el } = await show();
    expect(el.querySelector('ams-loading')).not.toBeNull();
    expect(el.querySelector('[data-testid="ben-settings-count"]')?.textContent).toBe('—');
  });

  it('a failed list offers «إعادة المحاولة», which reads it again', async () => {
    list = () => throwError(() => new Error('down'));
    const { el, settle, button, rows } = await show();
    expect(el.querySelector('ams-load-error')).not.toBeNull();
    expect(el.querySelector('[data-testid="ben-settings-count"]')?.textContent).toBe('—');
    list = () => of(ROWS);
    button('إعادة المحاولة')!.click();
    await settle();
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect(el.querySelector('ams-load-error')).toBeNull();
    expect(rows().length).toBe(2);
  });

  it('a press on a row opens its edit window with that row', async () => {
    const { settle, rows, window } = await show();
    rows()[1].click();
    await settle();
    expect(window()?.querySelector('h2')?.textContent?.trim()).toBe('تعديل نوع حالة');
    expect(window()?.querySelector('input')?.value).toBe('أرامل');
  });

  it('«تعطيل» saves the row and opens nothing; the loaded rows stay while the list is read again', async () => {
    const { el, settle, button, rows, window } = await show();
    list = () => NEVER;
    button('تعطيل', rows()[0])!.click();
    await settle();
    await settle();
    expect(update).toHaveBeenCalledExactlyOnceWith('a', { nameAr: 'أيتام', isActive: false });
    expect(window()).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(rows().length).toBe(2);
    expect(el.querySelector('ams-loading')).toBeNull();
  });

  /** Opens the governorate from its row and types another code. */
  async function editCode(code: string) {
    const page = await show('gov');
    page.rows()[0].click();
    await page.settle();
    const input = [...page.window()!.querySelectorAll('input')].find((i) => i.value === '23')!;
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await page.settle();
    return page;
  }

  it('«تعطيل» after a discarded edit of the same row saves the row as it was, not the discarded values', async () => {
    const { settle, button, rows, window } = await editCode('9');
    button('إلغاء', window()!)!.click();
    await settle();
    button('تجاهل', window()!)!.click();
    await settle();
    expect(window()).toBeNull();
    button('تعطيل', rows()[0])!.click();
    await settle();
    expect(updateCase).toHaveBeenCalledExactlyOnceWith('governorates', 'g', { nameAr: 'الفيوم', sortOrder: 3, code: '23', needCategoryId: null, isActive: false });
  });

  it('«حفظ» saves what was typed and leaves the row on', async () => {
    const { settle, button, window } = await editCode('24');
    button('حفظ', window()!)!.click();
    await settle();
    expect(updateCase).toHaveBeenCalledExactlyOnceWith('governorates', 'g', { nameAr: 'الفيوم', sortOrder: 3, code: '24', needCategoryId: null, isActive: true });
  });

  it('Enter on a row opens it; Enter on a button in the row is left to the button', async () => {
    const { settle, button, rows, window } = await show();
    const enter = () => new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    const onButton = enter();
    button('تعطيل', rows()[0])!.dispatchEvent(onButton);
    await settle();
    expect(onButton.defaultPrevented).toBe(false);
    expect(window()).toBeNull();
    rows()[0].dispatchEvent(enter());
    await settle();
    expect(window()).not.toBeNull();
  });

  it('who may only read has no create button, no row buttons and no row to press', async () => {
    canUpdate = false;
    const { el, settle, rows, window } = await show();
    expect(el.querySelector('[data-testid="ben-settings-add-ct"]')).toBeNull();
    expect(rows()[0].querySelector('button')).toBeNull();
    expect(rows()[0].hasAttribute('tabindex')).toBe(false);
    rows()[0].click();
    await settle();
    expect(window()).toBeNull();
  });
});
