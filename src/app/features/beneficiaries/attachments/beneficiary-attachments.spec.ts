import { InteractivityChecker } from '@angular/cdk/a11y';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { ATTACHMENT_LIMIT, type BeneficiaryAttachmentItem } from '@data/beneficiaries/models/beneficiary.model';
import { BeneficiaryAttachments } from './beneficiary-attachments';

const BEN = 'b-1';
const LIST_URL = `/api/families/${BEN}/attachments`;
const isContent = (url: string) => url.startsWith(`${LIST_URL}/`) && url.endsWith('/content');

function image(i: number): BeneficiaryAttachmentItem {
  return {
    id: `img-${String(i).padStart(2, '0')}`,
    title: `صورة ${i}`,
    originalName: `p${i}.png`,
    contentType: 'image/png',
    sizeBytes: 100,
    isImage: true,
    uploadedByEmployeeId: 'e-1',
    uploadedByNameAr: 'موظف',
    uploadedAtUtc: '2026-10-01T10:00:00Z',
  };
}

/** Change detection, effects and render hooks, then the microtasks / timers they queued. Not `whenStable()`: an open
 * request is a pending task, and these tests keep requests open on purpose. */
const settle = async (fixture: ComponentFixture<unknown>) => {
  for (let i = 0; i < 4; i++) {
    TestBed.tick();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
  }
};

/**
 * BS-W7 (C-1, C-2): the «المرفقات» tab at component level. jsdom has no IntersectionObserver, so `appInView` reports
 * every tile on screen once — the worst case for the old loop (50 visible tiles, a 32-URL cache).
 */
describe('BeneficiaryAttachments thumbnails (BS-W7)', () => {
  let http: HttpTestingController;
  let created = 0;
  let revoked = 0;

  beforeEach(() => {
    created = 0;
    revoked = 0;
    URL.createObjectURL = vi.fn(() => `blob:test-${++created}`);
    URL.revokeObjectURL = vi.fn(() => void revoked++);
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => false } },
        // jsdom has no layout; the lightbox's focus trap needs a checker that keeps its real rules otherwise.
        {
          provide: InteractivityChecker,
          useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: (el: HTMLElement) => !!(el as HTMLButtonElement).disabled },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  async function mount(items: readonly BeneficiaryAttachmentItem[]) {
    const fixture = TestBed.createComponent(BeneficiaryAttachments);
    document.body.append(fixture.nativeElement);
    fixture.componentRef.setInput('familyId', BEN);
    await settle(fixture);
    http.expectOne(LIST_URL).flush(items);
    await settle(fixture);
    return fixture;
  }

  const pending = (): TestRequest[] => http.match((r) => isContent(r.url));

  it('C-1: 50 visible images → exactly 50 content requests (≤ 4 at once), then 0 more; revoke = create after destroy', async () => {
    const fixture = await mount(Array.from({ length: ATTACHMENT_LIMIT }, (_, i) => image(i)));
    let total = 0;
    let peak = 0;
    for (let round = 0; round < 40; round++) {
      const open = pending();
      if (!open.length) break;
      peak = Math.max(peak, open.length);
      total += open.length;
      for (const req of open) req.flush(new Blob(['png']));
      await settle(fixture);
    }
    expect(total).toBe(ATTACHMENT_LIMIT);
    expect(peak).toBeLessThanOrEqual(4);
    await settle(fixture);
    expect(pending()).toEqual([]);
    expect(fixture.nativeElement.querySelectorAll('.att__thumb img').length).toBe(ATTACHMENT_LIMIT);
    expect(created).toBe(ATTACHMENT_LIMIT);
    fixture.destroy();
    expect(revoked).toBe(created);
  });

  it('C-2: a failed thumbnail shows «تعذّر التحميل», is not retried; the lightbox retries and shows the API error, a success replaces the tile', async () => {
    const fixture = await mount([image(1)]);
    const problem = { title: 'Beneficiary.AttachmentNotFound', status: 404, detail: 'المرفق غير موجود.' };
    // A blob request's error body is a Blob (the API's application/problem+json).
    const problemBlob = () => new Blob([JSON.stringify(problem)], { type: 'application/problem+json' });
    pending()[0].flush(problemBlob(), { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="att-thumb-failed"]')?.textContent).toContain('تعذّر التحميل');
    expect(pending()).toEqual([]);

    // The tile is still the button: the lightbox asks again, and shows the server's text.
    (el.querySelector('.att__thumb') as HTMLButtonElement).click();
    await settle(fixture);
    const retry = pending();
    expect(retry.length).toBe(1);
    retry[0].flush(problemBlob(), { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    expect(document.querySelector('[data-testid="att-lightbox"] [role="alert"]')?.textContent).toContain('المرفق غير موجود.');

    // «التالي» with one image does nothing; a second open retries again — this time it loads.
    (document.querySelector('[data-testid="att-lightbox"] [aria-label="إغلاق"]') as HTMLElement).click();
    await settle(fixture);
    (el.querySelector('.att__thumb') as HTMLButtonElement).click();
    await settle(fixture);
    pending()[0].flush(new Blob(['png']));
    await settle(fixture);
    expect(document.querySelector('[data-testid="att-lightbox"] img')).not.toBeNull();
    expect(el.querySelector('[data-testid="att-thumb-failed"]')).toBeNull();
    expect(el.querySelector('.att__thumb img')).not.toBeNull();
    expect(pending()).toEqual([]);
  });

  it('N2: a list reload clears the failures — one fresh automatic try, no loop', async () => {
    const fixture = await mount([image(1), image(2)]);
    for (const req of pending()) req.flush(null, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    // The interceptor-free test client does not retry: both tiles failed, nothing more is asked.
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[data-testid="att-thumb-failed"]').length).toBe(2);
    expect(pending()).toEqual([]);

    // An upload / remove reloads the list (here: the component's own reload).
    (fixture.componentInstance as unknown as { list: { reload(): void } }).list.reload();
    await settle(fixture);
    http.expectOne(LIST_URL).flush([image(1), image(2)]);
    await settle(fixture);
    const again = pending();
    expect(again.length).toBe(2);
    again[0].flush(new Blob(['png']));
    again[1].flush(null, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    expect(el.querySelectorAll('.att__thumb img').length).toBe(1);
    expect(el.querySelectorAll('[data-testid="att-thumb-failed"]').length).toBe(1);
    expect(pending()).toEqual([]);
  });
});

/** Ticket 314: the picture of an attachment opens in the shared side window (`ams-drawer`), like every window of the group. */
describe('BeneficiaryAttachments picture window', () => {
  beforeEach(() => {
    let created = 0;
    URL.createObjectURL = vi.fn(() => `blob:picture-${++created}`);
    URL.revokeObjectURL = vi.fn();
    const focusable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && (el.tabIndex >= 0 || el instanceof HTMLButtonElement);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PermissionService, useValue: { has: () => false } },
        {
          provide: InteractivityChecker,
          useValue: { isFocusable: focusable, isTabbable: focusable, isVisible: () => true, isDisabled: (el: HTMLElement) => !!(el as HTMLButtonElement).disabled },
        },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    document.body.innerHTML = '';
  });

  const win = () => document.querySelector<HTMLElement>('[data-testid="drawer-window"]');

  /** Three loaded pictures; the one at `index` is pressed as a person does (the button has the focus). */
  async function openPicture(index: number) {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(BeneficiaryAttachments);
    document.body.append(fixture.nativeElement);
    fixture.componentRef.setInput('familyId', BEN);
    await settle(fixture);
    http.expectOne(LIST_URL).flush([image(1), image(2), image(3)]);
    await settle(fixture);
    for (const req of http.match((r) => isContent(r.url))) req.flush(new Blob(['png']));
    await settle(fixture);
    const thumb = fixture.nativeElement.querySelectorAll('.att__thumb button')[index] as HTMLButtonElement;
    thumb.focus();
    thumb.click();
    await settle(fixture);
    return { fixture, thumb };
  }

  it('pressing a picture opens the shared side window, and no window made by hand', async () => {
    await openPicture(0);
    expect(win()?.querySelector('img')?.getAttribute('alt')).toBe('صورة 1');
    expect(document.querySelector('.att-lightbox')).toBeNull();
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(1);
  });

  it('says which picture it is, and goes to the next and the previous by its buttons and by the arrows', async () => {
    const { fixture } = await openPicture(0);
    const shown = () => [
      win()?.querySelector('h2')?.textContent?.trim(),
      win()?.querySelector('[data-testid="att-picture-count"]')?.textContent?.trim(),
      win()?.querySelector('img')?.getAttribute('alt'),
    ];
    const press = async (name: string) => {
      [...(win()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === name)?.click();
      await settle(fixture);
    };
    const key = async (name: string) => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
      await settle(fixture);
    };
    expect(shown()).toEqual(['صورة 1', '1 / 3', 'صورة 1']);
    await press('التالي');
    expect(shown()).toEqual(['صورة 2', '2 / 3', 'صورة 2']);
    await press('السابق');
    expect(shown()).toEqual(['صورة 1', '1 / 3', 'صورة 1']);
    // Right to left: the next picture is on the left. Before the first comes the last.
    await key('ArrowLeft');
    expect(shown()).toEqual(['صورة 2', '2 / 3', 'صورة 2']);
    await key('ArrowRight');
    await key('ArrowRight');
    expect(shown()).toEqual(['صورة 3', '3 / 3', 'صورة 3']);
    // On the window's edge the arrows change its size, not the picture.
    win()?.querySelector<HTMLElement>('[data-testid="drawer-grip"]')?.focus();
    await key('ArrowLeft');
    expect(shown()).toEqual(['صورة 3', '3 / 3', 'صورة 3']);
  });

  it('Escape closes it, and the focus is on the picture that opened it again', async () => {
    const { fixture, thumb } = await openPicture(1);
    expect(win()?.contains(document.activeElement)).toBe(true);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(win()).toBeNull();
    expect(document.activeElement).toBe(thumb);
  });
});
