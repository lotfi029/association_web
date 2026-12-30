import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { withParsedBlobError } from '@core/http/blob-error';
import { recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService, openBlob } from '@data/inventory/lending-api.service';
import type { LendingAttachmentItem, RetirementDetail } from '@data/inventory/models/lending.model';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsTableCards } from '@ui/table/table-cards';
import { formatInstantCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { unitStatusVariant, warehouseNames } from './lending-shared';
import { RetirementForms } from './retirement-forms';
import { requestStatusVariant, requestSteps, requestTitle } from './retirement-rules';

/**
 * One retirement request (association_docs#245), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page
 * (`/inventory/lending/retirement/<id>`): what it takes out and why, each device as it is now, and its files.
 */
@Component({
  selector: 'app-retirement-window',
  imports: [AmsButton, AmsDrawer, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, AmsTableCards, NgTemplateOutlet, RetirementForms, RouterLink],
  template: `
    <ng-template #status let-r>
      <ams-pill [variant]="variant(r.status)">{{ enumLabel('retirementStatus', r.status) }}</ams-pill>
    </ng-template>
    <ng-template #meta let-r>طلب <bdi dir="ltr">{{ r.number }}</bdi></ng-template>
    <ng-template #mainAction let-r>
      @if (steps().retire) {
        <ams-button variant="primary" (click)="forms.start('retire', r)" data-testid="rtr-approve">تكهين</ams-button>
      }
    </ng-template>
    <ng-template #otherActions let-r>
      @if (steps().cancel) {
        <ams-button variant="danger" (click)="forms.start('cancel', r)" data-testid="rtr-cancel">إلغاء الطلب</ams-button>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="title()" backLabel="التكهين" backLink="/inventory/lending" [backQuery]="{ tab: 'retirement' }">
        @if (request(); as r) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: r }" />
        }
        @if (request(); as r) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: r }" /></span>
        }
        @if (request(); as r) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: r }" />
        }
        @if (request(); as r) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: r }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="retirement" [open]="!!requestId()" [title]="title() || 'طلب تكهين'" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" (closed)="closed.emit()">
      @if (request(); as r) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: r }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: r }" /></span>
        </div>
      }
      <div class="record" data-testid="rtr-page">
        @if (d(); as d) {
          @if (d.request.hasLostLines && d.request.status === 'Pending') {
            <p class="note" data-testid="rtr-lost-note">في الطلب جهاز مفقود، فلا يُلغى الطلب. إن عُثر على الجهاز بعد التكهين فسجّل «عُثر عليه» من صفحته.</p>
          }
          <dl class="facts" data-testid="rtr-facts">
            @for (f of facts(); track f.label) {
              <dt>{{ f.label }}</dt>
              <dd>{{ f.text }}</dd>
            }
            @if (d.sourceLendingId) {
              <dt>نشأ من إرجاع</dt>
              <dd><a routerLink="/inventory/lending" [queryParams]="{ tab: 'lendings', open: d.sourceLendingId }"><bdi dir="ltr">{{ d.sourceLendingNumber ?? '—' }}</bdi></a></dd>
            }
          </dl>

          <section aria-label="الأجهزة" data-testid="rtr-lines">
            <h2>الأجهزة</h2>
            <table amsCards class="lines ams-cards-phone">
              <thead>
                <tr>
                  <th scope="col">الجهاز</th>
                  <th scope="col">الكمية</th>
                  <th scope="col">الحالة الفنية</th>
                  <th scope="col">الآن</th>
                </tr>
              </thead>
              <tbody>
                @for (l of d.lines; track l.id) {
                  <tr>
                    <th scope="row">
                      @if (l.unitId && canOpenDevices()) {
                        <a routerLink="/inventory/lending" [queryParams]="{ tab: 'units', open: l.unitId }">{{ l.productNameAr }}</a>
                      } @else {
                        {{ l.productNameAr }}
                      }
                      @if (l.unitNumber) {
                        <span class="under"><bdi dir="ltr">{{ l.unitNumber }}</bdi>@if (l.serialNumber) { · <bdi dir="ltr">{{ l.serialNumber }}</bdi>}</span>
                      }
                    </th>
                    <td data-label="الكمية">{{ formatNumber(l.quantity) }}</td>
                    <td data-label="الحالة الفنية">{{ l.condition ? enumLabel('unitCondition', l.condition) : '—' }}</td>
                    <td data-label="الآن">
                      @if (l.isLost && d.request.status === 'Pending') {
                        <ams-pill variant="danger">مفقود</ams-pill>
                      } @else if (l.unitStatus) {
                        <ams-pill [variant]="deviceVariant(l.unitStatus)">{{ enumLabel('unitStatus', l.unitStatus) }}</ams-pill>
                      } @else {
                        —
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </section>

          @if (d.attachments.length) {
            <section aria-label="المرفقات" data-testid="rtr-files">
              <h2>المرفقات</h2>
              <ul class="rows">
                @for (a of d.attachments; track a.id) {
                  <li>
                    <span><bdi>{{ a.originalName }}</bdi><span class="under">{{ a.kind === 'Photo' ? 'صورة' : 'محضر' }} · {{ formatInstantCairo(a.uploadedAtUtc) }}</span></span>
                    <ams-button [aria-label]="'فتح ' + a.originalName" (click)="openFile(a)">فتح</ams-button>
                  </li>
                }
              </ul>
              @if (error(); as said) {
                <p class="refusal" role="alert">{{ said }}</p>
              }
            </section>
          }
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذا الطلب غير موجود أو خارج مخازنك.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الطلب." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && (steps().retire || steps().cancel) && request(); as r) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: r }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: r }" />
        </div>
      }
    </ams-drawer>
    <app-retirement-forms #forms (done)="onDone()" />
  `,
  styleUrl: './lending-window.scss',
})
export class RetirementWindow {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly warehouse = warehouseNames();

  readonly requestId = input<string | null>(null);
  /** Rendered on the request's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  /** Asked for by the address: «تكهين» opens once the request is read, if it still waits and the person may. */
  readonly retire = input(false);
  readonly retireOpened = output<void>();
  readonly closed = output<void>();
  /** Something was done here: the list reads itself again. */
  readonly changed = output<void>();

  protected readonly variant = requestStatusVariant;
  protected readonly deviceVariant = unitStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly formatNumber = formatNumber;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly canOpenDevices = computed(() => this.permissions.has(InventoryPermissions.Lending.View));
  protected readonly pageLink = computed(() => (this.inPage() ? null : recordPageLink('retirement', this.requestId(), (p) => this.permissions.has(p))));

  protected readonly detail = safeRxResource({
    params: () => this.requestId() ?? undefined,
    stream: ({ params }) => this.api.retirement(params),
  });
  protected readonly d = computed((): RetirementDetail | null => (this.detail.hasValue() ? (this.detail.value() ?? null) : null));
  protected readonly request = computed(() => this.d()?.request ?? null);
  protected readonly title = computed(() => {
    const r = this.request();
    return r ? requestTitle(r) : '';
  });
  protected readonly steps = computed(() => requestSteps(this.request(), this.permissions.has(InventoryPermissions.Retirement.Request)));
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  protected readonly facts = computed<readonly { readonly label: string; readonly text: string }[]>(() => {
    const d = this.d();
    if (!d) return [];
    const r = d.request;
    const all: readonly (readonly [string, string | null])[] = [
      ['السبب', enumLabel('retirementReason', r.reason)],
      ['التفاصيل', d.details],
      ['المخزن', this.warehouse(r.warehouseId)],
      ['تاريخ الطلب', formatInstantCairo(r.requestedAtUtc)],
      ['انتهى في', r.decidedAtUtc && formatInstantCairo(r.decidedAtUtc)],
      ['طريقة التصرف', r.disposalMethod && enumLabel('disposalMethod', r.disposalMethod)],
      ['ملاحظة', d.decisionNote],
    ];
    return all.flatMap(([label, text]) => (text ? [{ label, text }] : []));
  });

  private readonly calls = new RecordCalls(this.requestId);
  /** Why a file could not be opened; said only on the request it is about. */
  protected readonly error = signal<string | null>(null);

  private readonly forms = viewChild.required(RetirementForms);

  constructor() {
    effect(() => {
      const request = this.request();
      if (!this.retire() || !request || request.id !== this.requestId()) return;
      untracked(() => {
        if (this.steps().retire) this.forms().start('retire', request);
        this.retireOpened.emit();
      });
    });
    effect(() => {
      this.requestId();
      this.error.set(null);
    });
  }

  protected onDone(): void {
    this.detail.reload();
    this.changed.emit();
  }

  protected async openFile(file: LendingAttachmentItem): Promise<void> {
    const here = this.calls.watch();
    this.error.set(null);
    try {
      openBlob(await firstValueFrom(this.api.file(`/api/inventory/lending-attachments/${file.id}`)), file.originalName);
    } catch (e) {
      const said = await withParsedBlobError(e);
      if (here()) this.error.set(said instanceof HttpErrorResponse ? this.errors.messageFor(said) : 'تعذّر فتح الملف.');
    }
  }
}
