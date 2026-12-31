import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { allowedActions, type NotificationKinds } from '@data/notifications/notification.model';
import { FamilyResearchTab } from '@features/beneficiaries/case-data/research-tab';
import { screen, words } from '@features/inventory/items/item.fixture';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { familyNotificationKinds } from './notification-kinds-families';

const VIEW = 'Inventory.Beneficiaries.View';
const UPDATE = 'Inventory.Beneficiaries.Update';
const ISSUE = 'Inventory.StockEntries.Create';
const LEND = 'Inventory.Lending.Manage';
const VIEW_MONEY = 'Beneficiaries.Needs.ViewMoney';
const SPEND = 'Finance.Transactions.Create';

/** The living part of a family's file, with the researcher's opinion alone. */
@Component({ selector: 'app-file', imports: [FamilyResearchTab], template: '<app-family-research-tab familyId="f1" />' })
class FamilyFile {}

describe('the kinds of «الأسر»', () => {
  beforeEach(() => screen());
  afterEach(() => screen());

  function start(...held: string[]): NotificationKinds {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'beneficiaries/f1/research', component: FamilyFile }, { path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
        { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (all: readonly string[]) => all.some((p) => held.includes(p)) } },
      ],
    });
    return TestBed.runInInjectionContext(familyNotificationKinds);
  }
  const buttons = (kinds: NotificationKinds, kind: number) => allowedActions(kinds[kind]).map((a) => a.label);
  const goes = async (kinds: NotificationKinds, kind: number, record: string, url: string): Promise<void> => {
    allowedActions(kinds[kind])[0].open(record, () => undefined);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe(url));
  };

  it('a need that can be delivered opens its confirmation, for who may issue or lend', async () => {
    const kinds = start(VIEW, ISSUE);
    expect(kinds[7].pageLabel).toBe('الاحتياجات');
    expect(buttons(kinds, 7)).toEqual(['تسليم']);
    await goes(kinds, 7, 'n1', '/beneficiaries/needs/execute?ids=n1');
  });

  it('who lends delivers too, and who does neither has no button', () => {
    expect(buttons(start(VIEW, LEND), 7)).toEqual(['تسليم']);
    TestBed.resetTestingModule();
    expect(buttons(start(VIEW), 7)).toEqual([]);
  });

  it('a money need opens the same confirmation, for finance staff who see money needs only', async () => {
    const kinds = start(VIEW_MONEY, SPEND);
    expect(kinds[8].pageLabel).toBe('الاحتياجات');
    expect(buttons(kinds, 8)).toEqual(['صرف']);
    await goes(kinds, 8, 'n2', '/beneficiaries/needs/execute?ids=n2');
    TestBed.resetTestingModule();
    expect(buttons(start(VIEW_MONEY), 8)).toEqual([]);
  });

  it('a need near its date, or late, opens in its window on the needs page', async () => {
    const kinds = start(VIEW, UPDATE);
    expect(kinds[9].pageLabel).toBe('الاحتياجات');
    expect(buttons(kinds, 9)).toEqual(['عرض']);
    await goes(kinds, 9, 'n3', '/beneficiaries/needs?open=n3');
  });

  describe('a research that is not finished', () => {
    const SAVED = {
      researcherName: 'منى', researchDate: '2026-12-01', researcherOpinion: 'NeedsCompletion', researcherOpinionAr: 'تحتاج استكمال', aidInKind: true, aidCash: false,
      researcherNotes: null, reviewerName: null, reviewDate: null, reviewerNotes: null,
    };
    /** The file as the notification opens it, once the research has come. */
    async function open(...held: string[]) {
      const kinds = start(...held);
      const harness = await RouterTestingHarness.create();
      const [action] = allowedActions(kinds[10]);
      if (action) action.open('f1', () => undefined);
      else await TestBed.inject(Router).navigateByUrl('/beneficiaries/f1/research?do=edit');
      const http = TestBed.inject(HttpTestingController);
      await vi.waitFor(() => {
        harness.detectChanges();
        http.expectOne('/api/families/f1/research').flush(SAVED);
      });
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
      await vi.waitFor(() => {
        harness.detectChanges();
        expect(TestBed.inject(Router).url).toBe('/beneficiaries/f1/research');
      });
      return { harness, http, form: () => document.querySelector('[data-testid="research-form"]') };
    }

    it('opens its form filled with what is saved, once, and nothing is sent', async () => {
      const { form, harness, http } = await open(VIEW, UPDATE);
      expect(form()).not.toBeNull();
      expect(form()!.querySelector<HTMLSelectElement>('select')!.value).toBe('NeedsCompletion');
      expect(form()!.querySelector<HTMLInputElement>('input')!.value).toBe('منى');
      http.verify();
      [...form()!.querySelectorAll('button')].find((b) => words(b) === 'إلغاء')!.click();
      harness.detectChanges();
      expect(form()).toBeNull();
    });

    it('is only read by who may not change it', async () => {
      const { form, harness } = await open(VIEW);
      expect(form()).toBeNull();
      expect(words(harness.routeNativeElement)).toContain('تحتاج استكمال');
    });

    it('has «إكمال» on the page of the families', () => {
      const kinds = start(VIEW, UPDATE);
      expect(kinds[10].pageLabel).toBe('الأسر');
      expect(buttons(kinds, 10)).toEqual(['إكمال']);
    });
  });
});
