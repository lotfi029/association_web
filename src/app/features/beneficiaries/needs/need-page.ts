import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { NeedEditor } from './need-editor';
import { NeedWindow } from './need-window';

/**
 * NWF N5 slice B (05 `need-window`, «فتح كصفحة كاملة»): one need as a page, `/beneficiaries/needs/<id>`, guarded like the
 * needs page (`Inventory.Beneficiaries.View`). It is the need window rendered inline (`amsDrawerPage`), so its top
 * (`ams-record-top`), every card and every button are the window's own, laid out as a details page; «تعديل» opens the form here. A hidden or unknown need reads «غير موجود أو لا يمكن عرضه» (the server's 404).
 */
@Component({
  selector: 'app-need-page',
  imports: [AmsDrawerPage, AmsPageFrame, NeedEditor, NeedWindow],
  template: `
    <ams-page-frame>
    <div amsDrawerPage>
      <app-need-window #win [needId]="id()" [inPage]="true" (deleted)="back()" (editRequested)="editor.edit($event)" (copyRequested)="editor.copy($event)" (expenseRequested)="expense(win.familyId(), $event)" />
    </div>
    </ams-page-frame>
    <app-need-editor #editor (saved)="saved($event?.id ?? null, win)" />
  `,
})
export class NeedPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  /** A new need (made from a reversed one) opens on its own page. */
  protected saved(createdId: string | null, win: NeedWindow): void {
    if (createdId) void this.router.navigate(['/beneficiaries/needs', createdId]);
    else win.reload();
  }

  protected back(): void {
    void this.router.navigate(['/beneficiaries/needs']);
  }

  protected expense(familyId: string | null, lineId: string): void {
    if (familyId) void this.router.navigate(['/beneficiaries', familyId, 'money'], { queryParams: { expense: lineId } });
  }
}
