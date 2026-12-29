import { Component, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { DraftPage } from '../draft/draft-page';
import { DocumentWindow } from '../window/document-window';

/** One stock document as a page, `/inventory/documents/<id>`: its window's content and steps, rendered inline. With `?edit=1` the
 * form of its draft. */
@Component({
  selector: 'app-document-page',
  imports: [AmsDrawerPage, AmsPageFrame, DocumentWindow, DraftPage],
  template: `
    @if (editing()) {
      <app-draft-page />
    } @else {
      <ams-page-frame data-testid="document-page">
        <div amsDrawerPage>
          <app-document-window [documentId]="id()" [inPage]="true" (deleted)="back()" />
        </div>
      </ams-page-frame>
    }
  `,
  host: { style: 'display: block' },
})
export class DocumentPage implements AsksBeforeLeaving {
  private readonly draft = viewChild(DraftPage);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly editing = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('edit') === '1')), { initialValue: this.route.snapshot.queryParamMap.get('edit') === '1' });

  mayLeave(): boolean | Promise<boolean> {
    return this.draft()?.mayLeave() ?? true;
  }

  protected back(): void {
    void this.router.navigate(['/inventory/documents']);
  }
}
