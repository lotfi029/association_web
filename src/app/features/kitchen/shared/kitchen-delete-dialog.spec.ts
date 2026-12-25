import { HttpTestingController } from '@angular/common/http/testing';
import { Component, signal, viewChild } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handOutProviders, reader, refusal, screen, words } from '../meals-out/hand-out.fixture';
import { KitchenDeleteDialog } from './kitchen-delete-dialog';

const RUN = '/api/kitchen/production-runs/r1';
const preview = (over: object = {}) => ({
  entity: 'ProductionRun', id: 'r1', number: 'KPR_1', token: 't1', rowCount: 3, rows: [{ table: 'MealBatches', count: 1 }], invDocs: [], servingsRestored: 0,
  recalculated: [], blockers: [], notes: [], ...over,
});

@Component({
  imports: [KitchenDeleteDialog],
  template: `<app-kitchen-delete-dialog kind="run" [id]="id()" label="التشغيلة" (deleted)="told = told + 1" />`,
})
class Host {
  readonly dialog = viewChild.required(KitchenDeleteDialog);
  readonly id = signal('r1');
  told = 0;
}

describe('KitchenDeleteDialog', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;
  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 3; i++) {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    fixture.detectChanges();
  };
  const page = reader(root, settle);
  const deletes = () => http.match((r) => r.method === 'DELETE');
  const shown = () => page.byId('kitchen-delete-dialog');

  beforeEach(async () => {
    localStorage.clear();
    screen();
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...handOutProviders([])] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Host);
    await settle();
    void fixture.componentInstance.dialog().start();
    await settle();
  });
  afterEach(() => TestBed.resetTestingModule());

  it('says what goes with the record, asks why, and sends the reason with the preview\'s token', async () => {
    http.expectOne(`${RUN}/delete-preview`).flush(preview());
    await settle();
    expect(words(page.byId('kitchen-delete-preview'))).toContain('دفعات الوجبات: 1');
    await page.press('حذف');
    expect(words(shown())).toContain('اكتب سبب الحذف.');
    expect(deletes()).toEqual([]);
    await page.type(page.field('سبب الحذف'), ' تجربة ');
    await page.press('حذف');
    const [sent] = deletes();
    expect([sent.request.url, sent.request.body]).toEqual([RUN, { reason: 'تجربة', token: 't1' }]);
    sent.flush({ logId: 'g1', entity: 'ProductionRun', number: 'KPR_1', rowCount: 3, cancelledDocuments: [] });
    await settle();
    expect(shown()).toBeNull();
    expect(fixture.componentInstance.told).toBe(1);
  });

  it('when the records moved meanwhile, nothing is deleted and the new preview is shown', async () => {
    http.expectOne(`${RUN}/delete-preview`).flush(preview());
    await settle();
    await page.type(page.field('سبب الحذف'), 'تجربة');
    await page.press('حذف');
    const moved = refusal('Delete.PlanChanged', 'تغيّرت السجلات.');
    deletes()[0].flush(moved.body, moved.options);
    await settle();
    http.expectOne(`${RUN}/delete-preview`).flush(preview({ token: 't2', rows: [{ table: 'MealBatches', count: 2 }] }));
    await settle();
    expect(words(page.byId('kitchen-delete-preview'))).toContain('دفعات الوجبات: 2');
    expect(words(shown())).toContain('راجع المعاينة الجديدة');
    expect(fixture.componentInstance.told).toBe(0);
    await page.press('حذف');
    expect(deletes()[0].request.body).toEqual({ reason: 'تجربة', token: 't2' });
  });

  it('another record under it closes it: what was asked about one is never done to the other', async () => {
    http.expectOne(`${RUN}/delete-preview`).flush(preview());
    await settle();
    await page.type(page.field('سبب الحذف'), 'تجربة');
    fixture.componentInstance.id.set('r2');
    await settle();
    expect(shown()).toBeNull();
    expect(deletes()).toEqual([]);
  });

  it('an answer that comes after another record was opened closes nothing there', async () => {
    http.expectOne(`${RUN}/delete-preview`).flush(preview());
    await settle();
    await page.type(page.field('سبب الحذف'), 'تجربة');
    await page.press('حذف');
    const [late] = deletes();
    fixture.componentInstance.id.set('r2');
    await settle();
    void fixture.componentInstance.dialog().start();
    await settle();
    http.expectOne('/api/kitchen/production-runs/r2/delete-preview').flush(preview({ id: 'r2', number: 'KPR_2', token: 't2' }));
    await settle();
    late.flush({ logId: 'g1', entity: 'ProductionRun', number: 'KPR_1', rowCount: 3, cancelledDocuments: [] });
    await settle();
    expect(words(shown())).toContain('KPR_2');
    expect(fixture.componentInstance.told).toBe(0);
  });

  it('a record that cannot be deleted says why, and offers no «حذف»', async () => {
    const blocker = { code: 'x', documentNumber: 'SI_1', itemId: 'i1', itemNameAr: 'أرز', needed: 5, available: 2, lineNumber: null, entity: null, entityId: null, order: 1 };
    http.expectOne(`${RUN}/delete-preview`).flush(preview({ blockers: [blocker] }));
    await settle();
    expect(words(page.byId('kitchen-delete-blockers'))).toContain('«أرز»');
    expect(page.buttons()).not.toContain('حذف');
  });
});
