import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type ParamMap, Router } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import type { DocType, DocumentHeaderInput } from '@data/inventory/models/document.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { canCreateDoc, DOC_META, DOC_TABS, docTypeText, DOC_TYPES, isDocType, newDocTitle, warehouseFields } from '../shared/document-rules';
import { DraftFields } from './draft-fields';
import { DraftStore } from './draft-store';

/** What a link knows of a new document: `?returnOf=` starts the return of that document;
 * else `?type=&receiptKind=&supplierId=&issueTo=&familyId=&warehouseId=&reason=&purchaseOrderId=&date=`. */
function known(type: DocType, q: ParamMap): Partial<DocumentHeaderInput> {
  const fields = warehouseFields(type);
  const warehouse = q.get('warehouseId'); // the type's own warehouse
  const source = fields.source && (q.get('sourceWarehouseId') ?? warehouse);
  const target = fields.target && (q.get('targetWarehouseId') ?? (fields.source ? null : warehouse));
  const [kind, issueTo, date] = [q.get('receiptKind'), q.get('issueTo'), q.get('date')];
  const issue = type === 'StockIssue';
  const receipt = type === 'PurchaseReceipt';
  return {
    ...(date ? { postingDate: date } : {}),
    ...(source ? { sourceWarehouseId: source } : {}),
    ...(target ? { targetWarehouseId: target } : {}),
    ...(receipt && kind === 'Donation' ? { receiptKind: kind } : {}),
    ...(issue && issueTo === 'Internal' ? { issueTo, reason: q.get('reason') } : {}),
    ...(type === 'StockAdjustment' && q.get('reason') ? { reason: q.get('reason') } : {}),
    supplierId: receipt ? q.get('supplierId') : null,
    familyId: issue && issueTo !== 'Internal' ? q.get('familyId') : null,
    purchaseOrderId: receipt ? q.get('purchaseOrderId') : null,
  };
}

/**
 * A document that is typed, as a page (association_docs#238): a new one (`/inventory/documents/new?type=`, with what its link knows)
 * and a saved draft (`/inventory/documents/<id>?edit=1`). It holds what its window holds. A return is typed here only (`?returnOf=<id>`,
 * association_docs#239): it starts from its original.
 */
@Component({
  selector: 'app-draft-page',
  imports: [AmsButton, AmsCard, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsNeedChips, AmsPageFrame, AmsRecordTop, DraftFields],
  providers: [DraftStore],
  template: `
    <ams-page-frame data-testid="draft-page">
      <ams-record-top frameTitle [heading]="heading()" backLabel="المستندات" backLink="/inventory/documents" [backQuery]="list()">
        @if (store.doc(); as d) {
          <span recordMeta><bdi dir="ltr">{{ d.header.number }}</bdi>&ngsp;<ams-need-chips [needs]="d.needs ?? []" /></span>
        } @else {
          <span recordMeta>{{ hint() }}</span>
        }
        @if (state() === 'ready') {
          <ng-container recordMain>
            @if (store.mayFinish()) {
              <ams-button variant="primary" data-testid="draft-finish" [disabled]="store.busy() || store.waiting()" (click)="finish()">{{ store.verb() }}</ams-button>
            } @else {
              <ams-button variant="primary" data-testid="draft-save" [disabled]="store.busy()" (click)="keep()">حفظ كمسودة</ams-button>
            }
          </ng-container>
        }
        @if (state() === 'ready' && store.mayFinish()) {
          <ams-button recordActions data-testid="draft-save" [disabled]="store.busy()" (click)="keep()">حفظ كمسودة</ams-button>
        }
        <ams-button recordActions variant="ghost" data-testid="draft-cancel" [disabled]="store.busy()" (click)="leave()">إلغاء</ams-button>
      </ams-record-top>
      <ams-card>
        <div class="typed">
        @switch (state()) {
          @case ('ready') {
            <app-draft-fields />
          }
          @case ('missing') {
            <p class="muted" role="status" data-testid="document-missing">المستند غير موجود أو خارج صلاحياتك.</p>
          }
          @case ('not-yours') {
            <p class="muted" role="status" data-testid="draft-not-yours">ليست لديك صلاحية إنشاء هذا النوع من المستندات.</p>
          }
          @case ('failed') {
            <ams-load-error message="تعذّر تحميل المستند." (retried)="read(id())" />
          }
          @default {
            <ams-loading />
          }
        }
        </div>
      </ams-card>
    </ams-page-frame>
    <ams-leave-confirm />
  `,
  styles: `
    :host {
      display: block;
    }
    /* A card with no heading has no room above what is in it. */
    .typed {
      padding-block-start: var(--s5);
    }
    .muted {
      margin: 0;
      color: var(--text-2);
    }
  `,
})
export class DraftPage implements AsksBeforeLeaving {
  protected readonly store = inject(DraftStore);
  private readonly api = inject(DocumentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly question = viewChild(AmsLeaveConfirm);

  /** Null on `/new`. */
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  /** The document a new return takes back from. */
  private readonly returnOf = this.route.snapshot.queryParamMap.get('returnOf');
  protected readonly state = signal<'loading' | 'ready' | 'missing' | 'not-yours' | 'failed'>('loading');

  protected readonly heading = computed(() => {
    const type = this.store.type();
    const back = this.store.isReturn();
    const title = back ? docTypeText({ docType: type, isReturn: true, receiptKind: null }) : DOC_META[type].title;
    if (this.id()) return `تعديل ${title}`;
    return back ? `${title} جديد` : newDocTitle(type);
  });
  protected readonly hint = computed(() => (this.id() || this.store.isReturn() ? '' : DOC_META[this.store.type()].hint));
  protected readonly list = computed(() => ({ tab: DOC_TABS[this.store.type()] }));

  /** The reader's warehouses are in, or their read failed and the fields say so. It stays so while they are read again: a new
   * document starts once. */
  private readonly warehousesSettled = linkedSignal<boolean, boolean>({
    source: this.scope.warehouseScopeSettled,
    computation: (now, before) => now || (before?.value ?? false),
  });

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      const id = this.id();
      // A new document takes the warehouse chosen at the top as it starts; a saved one and a return have their own.
      if (!id && !this.returnOf && !this.warehousesSettled()) return;
      untracked(() => void this.read(id));
    });
  }

  protected async read(id: string | null): Promise<void> {
    const returnOf = id ? null : this.returnOf;
    if (!id && !returnOf) return this.startNew();
    this.state.set('loading');
    try {
      if (returnOf) {
        const original = await firstValueFrom(this.api.getById(returnOf));
        if (!original.allowedActions.includes('return')) return this.show(returnOf);
        this.store.startReturn(original);
        return this.state.set('ready');
      }
      if (!id) return;
      const doc = await firstValueFrom(this.api.getById(id));
      if (this.id() !== id) return;
      if (!doc.allowedActions.includes('edit')) return void this.show(id);
      await this.store.load(doc);
      if (this.id() === id) this.state.set('ready');
    } catch (e) {
      if (this.id() === id) this.state.set(e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status) ? 'missing' : 'failed');
    }
  }
  private startNew(): void {
    const q = this.route.snapshot.queryParamMap;
    const asked = q.get('type');
    const may = (type: DocType): boolean => canCreateDoc(type, (p) => this.permissions.has(p));
    // A link that names no type starts a receipt, or the first type the reader may create.
    const type = isDocType(asked) ? asked : may('PurchaseReceipt') ? 'PurchaseReceipt' : (DOC_TYPES.find(may) ?? 'PurchaseReceipt');
    this.store.start(type, known(type, q));
    this.state.set(may(type) ? 'ready' : 'not-yours');
  }

  protected async keep(): Promise<void> {
    this.show(await this.store.keep());
  }
  protected async finish(): Promise<void> {
    this.show(await this.store.finish());
  }
  /** The document itself, in the place of what was typed. */
  private show(id: string | null): void {
    if (id) void this.router.navigate(['/inventory/documents', id], { queryParams: { edit: null }, replaceUrl: true });
  }
  protected leave(): void {
    const id = this.id() ?? this.returnOf;
    if (id) void this.router.navigate(['/inventory/documents', id], { queryParams: { edit: null } });
    else void this.router.navigate(['/inventory/documents'], { queryParams: this.list() });
  }

  mayLeave(): boolean | Promise<boolean> {
    return this.question()?.mayLeave({ saving: this.store.busy(), changed: this.store.unsaved() }) ?? true;
  }
}
