import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/inventory/documents-export';
import { LendingApiService, openBlob } from '@data/inventory/lending-api.service';
import type { PeriodType } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsTableCards } from '@ui/table/table-cards';
import { countAr, formatDateOnly, formatInstantCairo, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { telHref, waHref } from '@util/phone';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import type { LendingTab } from './lending-address';
import { dueText, type LendingStep, rowSteps } from './lending-now';
import { lendingStatusVariant } from './lending-shared';
import { type LendingForm, LendingSteps } from './lending-steps';

interface FormButton {
  readonly form: LendingForm;
  readonly label: string;
}

const TABS: readonly { readonly id: LendingTab; readonly label: string }[] = [
  { id: 'now', label: 'الإعارة' },
  { id: 'log', label: 'السجل' },
];

/**
 * One loan (association_docs#243), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page
 * (`/inventory/lending/<id>`): what it waits for, who has the devices, each device, the returns and the period changes.
 */
@Component({
  selector: 'app-lending-window',
  imports: [AmsButton, AmsDrawer, AmsLoadError, AmsLoading, AmsMenuButton, AmsNeedChips, AmsPill, AmsRecordTop, AmsTableCards, LendingSteps, NgTemplateOutlet, RouterLink],
  template: `
    <ng-template #status let-l>
      <ams-pill [variant]="variant(l.status)">{{ enumLabel('lendingStatus', l.status) }}</ams-pill>
    </ng-template>
    <ng-template #meta let-l>إعارة <bdi dir="ltr">{{ l.number }}</bdi></ng-template>
    <ng-template #mainAction let-l>
      @if (steps().main; as main) {
        <ams-button variant="primary" (click)="forms.start(main.form, l.id)" [attr.data-testid]="'lnd-' + main.form">{{ main.label }}</ams-button>
      }
    </ng-template>
    <ng-template #otherActions let-l>
      @if (steps().period; as period) {
        <ams-button (click)="forms.start(period.form, l.id)" data-testid="lnd-period">{{ period.label }}</ams-button>
      }
      @if (l.status !== 'Cancelled') {
        <ams-button (click)="print('/api/inventory/lendings/' + l.id + '/pledge.pdf', 'إقرار-' + l.number + '.pdf')" data-testid="lnd-print-pledge">طباعة الإقرار</ams-button>
      }
      <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="lnd-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([l.id], $event)" />
      @if (steps().cancel) {
        <ams-button variant="danger" (click)="forms.start('cancel', l.id)" data-testid="lnd-cancel">إلغاء المسودة</ams-button>
      }
      @if (error() ?? refusal(); as said) {
        <p class="refusal" role="alert">{{ said }}</p>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="loan()?.familyNameAr ?? ''" backLabel="الإعارات" backLink="/inventory/lending" [backQuery]="{ tab: 'lendings' }">
        @if (loan(); as l) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: l }" />
        }
        @if (loan(); as l) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: l }" /></span>
        }
        @if (loan(); as l) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: l }" />
        }
        @if (loan(); as l) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: l }" />
        }
      </ams-record-top>
    }

    <ams-drawer
      sizeKey="lending"
      [open]="!!lendingId()"
      [title]="loan()?.familyNameAr ?? 'إعارة'"
      [band]="true"
      [tallOnPhone]="true"
      [pageLink]="pageLink()"
      [tabs]="tabs"
      [activeTabId]="tab()"
      (activeTabIdChange)="tabChange.emit($event)"
      (closed)="closed.emit()"
    >
      @if (loan(); as l) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: l }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: l }" /></span>
        </div>
      }
      <div class="record" data-testid="lnd-lending-page">
        @if (loan() && tab() === 'log') {
          @if (history.hasValue()) {
            <ol class="log" data-testid="lnd-timeline">
              @for (e of history.value() ?? []; track $index) {
                <li>
                  <strong>{{ e.kindAr }} <bdi dir="ltr">{{ e.unitNumber }}</bdi></strong>
                  <span class="under">{{ formatInstantCairo(e.atUtc) }}@if (e.documentNumber && e.documentNumber !== loan()?.number) { · <bdi dir="ltr">{{ e.documentNumber }}</bdi>}</span>
                  @if (e.note) {
                    <span class="under">{{ e.note }}</span>
                  }
                </li>
              }
            </ol>
          } @else if (history.error()) {
            <ams-load-error message="تعذّر تحميل السجل." (retried)="history.reload()" />
          } @else {
            <ams-loading />
          }
        } @else if (d(); as d) {
          @let l = d.lending;
          @if (l.isOverdue || l.isDueSoon || l.isOpenFollowUp) {
            <p class="note" [class.note--late]="l.isOverdue" data-testid="lnd-due">{{ dueText(l, today) }}</p>
          }
          @if (d.needs?.length) {
            <p class="need"><ams-need-chips [needs]="d.needs ?? []" /></p>
          }
          <dl class="facts" data-testid="lnd-facts">
            <dt>الأسرة</dt>
            <dd>
              @if (canOpenFamily()) {
                <a [routerLink]="['/beneficiaries', l.familyId, 'lendings']" data-testid="lnd-family-link">{{ l.familyNameAr ?? '—' }}</a>
              } @else {
                {{ l.familyNameAr ?? '—' }}
              }
              @if (l.memberNameAr) {
                <span class="under">{{ l.memberNameAr }}</span>
              }
              @if (l.familyNumber) {
                <span class="under"><bdi dir="ltr">{{ l.familyNumber }}</bdi></span>
              }
            </dd>
            <dt>المستلم</dt>
            <dd>
              {{ l.receiverName }}
              @if (telHref(l.receiverPhone); as tel) {
                <a class="tel" dir="ltr" [href]="tel" [attr.aria-label]="'اتصال ' + l.receiverName">{{ l.receiverPhone }}</a>
              }
              @if (waHref(l.receiverPhone); as wa) {
                <a class="tel wa" [href]="wa" target="_blank" rel="noopener">واتساب</a>
              }
            </dd>
            @for (f of facts(); track f.label) {
              <dt>{{ f.label }}</dt>
              <dd>{{ f.text }}</dd>
            }
          </dl>

          <section aria-label="الأجهزة" data-testid="lnd-devices">
            <h2>الأجهزة</h2>
            <table amsCards class="lines ams-cards-phone">
              <thead>
                <tr>
                  <th scope="col">الجهاز</th>
                  <th scope="col">عند التسليم</th>
                  <th scope="col">الآن</th>
                </tr>
              </thead>
              <tbody>
                @for (i of d.items; track i.id) {
                  <tr>
                    <th scope="row">
                      <a routerLink="/inventory/lending" [queryParams]="{ tab: 'units', open: i.unitId }">{{ i.productNameAr }}</a>
                      <span class="under"><bdi dir="ltr">{{ i.unitNumber }}</bdi>@if (i.serialNumber) { · <bdi dir="ltr">{{ i.serialNumber }}</bdi>}</span>
                    </th>
                    <td data-label="عند التسليم">{{ i.conditionOutAr }}</td>
                    <td data-label="الآن">
                      @if (i.isOpen) {
                        لدى الأسرة
                      } @else if (i.returnedOn) {
                        {{ i.outcomeAr ?? 'أُعيد' }} {{ formatDateOnly(i.returnedOn) }}
                        <span class="under">{{ i.conditionInAr ?? '—' }} · {{ i.unitStatusAr }}</span>
                      } @else {
                        {{ i.outcomeAr ?? i.unitStatusAr }}
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </section>

          @if (d.returns.length) {
            <section aria-label="المرتجعات" data-testid="lnd-returns">
              <h2>المرتجعات</h2>
              <ul class="rows">
                @for (r of d.returns; track r.id) {
                  <li>
                    <span><bdi dir="ltr">{{ r.number }}</bdi> · {{ formatDateOnly(r.returnedOn) }}<span class="under">سلّمه {{ r.returnedByName }} · {{ devices(r.lines) }}</span></span>
                    <ams-button (click)="print('/api/inventory/lending-returns/' + r.id + '/receipt.pdf', 'مرتجع-' + r.number + '.pdf')">طباعة الإيصال</ams-button>
                  </li>
                }
              </ul>
            </section>
          }

          @if (d.periodChanges.length) {
            <section aria-label="تعديلات المدة" data-testid="lnd-periods">
              <h2>تعديلات المدة</h2>
              <ul class="rows">
                @for (c of d.periodChanges; track c.id) {
                  <li>
                    <span>{{ c.changeTypeAr }}: من {{ period(c.oldPeriodType, c.oldDate) }} إلى {{ period(c.newPeriodType, c.newDate) }}<span class="under">{{ c.reason }} · {{ formatInstantCairo(c.atUtc) }}</span></span>
                  </li>
                }
              </ul>
            </section>
          }

          @if (d.attachments.length) {
            <section aria-label="المرفقات" data-testid="lnd-files">
              <h2>المرفقات</h2>
              <ul class="rows">
                @for (a of d.attachments; track a.id) {
                  <li>
                    <span><bdi>{{ a.originalName }}</bdi><span class="under">{{ fileKind(a.kind) }} · {{ formatInstantCairo(a.uploadedAtUtc) }}</span></span>
                    <ams-button [aria-label]="'فتح ' + a.originalName" (click)="print('/api/inventory/lending-attachments/' + a.id, a.originalName)">فتح</ams-button>
                  </li>
                }
              </ul>
            </section>
          }
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذه الإعارة غير موجودة أو خارج مخازنك.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الإعارة." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && loan(); as l) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: l }" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: l }" />
        </div>
      }
    </ams-drawer>
    <app-lending-steps #forms (done)="onDone()" />
  `,
  styleUrl: './lending-window.scss',
})
export class LendingWindow {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);

  readonly lendingId = input<string | null>(null);
  /** Rendered on the loan's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  /** «الإعارة» or «السجل»; who opens the window keeps it in the address. */
  readonly tab = input<LendingTab>('now');
  /** Why the step that led here was not finished (a new loan that was kept as a draft). */
  readonly refusal = input<string | null>(null);
  /** The form to open it at, once it is read, if the loan still takes it from this person. */
  readonly step = input<LendingStep | null>(null);
  readonly stepOpened = output<void>();
  readonly tabChange = output<string>();
  readonly closed = output<void>();
  /** Something was done here: the list reads itself again. */
  readonly changed = output<void>();

  protected readonly tabs = TABS;

  /** Its own page, on the same tab. */
  protected readonly pageLink = computed(() => {
    const page = this.inPage() ? null : recordPageLink('lending', this.lendingId(), (p) => this.permissions.has(p));
    return page && this.tab() === 'log' ? `${page}?at=log` : page;
  });
  protected readonly variant = lendingStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly dueText = dueText;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly today = todayCairo();
  protected readonly canOpenFamily = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));

  protected readonly detail = safeRxResource({
    params: () => this.lendingId() ?? undefined,
    stream: ({ params }) => this.api.lending(params),
  });
  private readonly canManage = computed(() => this.permissions.has(InventoryPermissions.Lending.Manage));
  /** The forms this loan takes now, for who may change it. */
  protected readonly steps = computed((): { readonly main: FormButton | null; readonly period: FormButton | null; readonly cancel: boolean } => {
    const l = this.loan();
    const draft = this.canManage() && l?.status === 'Draft';
    // The same buttons, with the same words, as the loan's row.
    const [back, period] = l ? rowSteps(l, this.canManage()).map(({ step, label }) => ({ form: step, label })) : [];
    return { main: draft ? { form: 'handover', label: 'تسليم' } : (back ?? null), period: period ?? null, cancel: draft };
  });
  protected readonly exporting = injectDocumentsExport('lendings', true);
  protected onDone(): void {
    this.detail.reload();
    if (this.tab() === 'log') this.history.reload();
    this.changed.emit();
  }

  /** Read when its tab is opened. */
  protected readonly history = safeRxResource({
    params: () => (this.tab() === 'log' ? (this.lendingId() ?? undefined) : undefined),
    stream: ({ params }) => this.api.timeline(params),
  });
  protected readonly d = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly loan = computed(() => this.d()?.lending ?? null);
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  protected readonly facts = computed<readonly { readonly label: string; readonly text: string }[]>(() => {
    const d = this.d();
    if (!d) return [];
    const l = d.lending;
    const all: readonly (readonly [string, string | null])[] = [
      ['سبب الإعارة', l.purpose],
      ['تاريخ الإعارة', l.status === 'Draft' ? 'لم تُسلَّم بعد' : formatDateOnly(l.lentOn)],
      ['موعد الإرجاع', this.period(l.periodType, l.expectedReturnDate)],
      ['انتهت في', l.actualEndDate && formatDateOnly(l.actualEndDate)],
      ['المخزن', this.reference.warehouses().get(l.warehouseId)?.nameAr ?? '—'],
      ['الإدخال', l.isOpening ? 'قرض قائم عند بدء النظام' : l.isHistorical ? 'إعارة سابقة (تاريخية)' : null],
      ['سبب الإلغاء', d.cancelReason],
      ['ملاحظات', d.notes],
    ];
    return all.flatMap(([label, text]) => (text ? [{ label, text }] : []));
  });

  private readonly calls = new RecordCalls(this.lendingId);
  /** Why a paper could not be made; said only on the loan it is about. */
  protected readonly error = signal<string | null>(null);

  private readonly forms = viewChild.required(LendingSteps);

  constructor() {
    effect(() => {
      const step = this.step();
      const loan = this.loan();
      if (!step || loan?.id !== this.lendingId()) return;
      untracked(() => {
        const { main, period } = this.steps();
        if (main?.form === step || period?.form === step) void this.forms().start(step, loan.id);
        this.stepOpened.emit();
      });
    });
    effect(() => {
      this.lendingId();
      this.error.set(null);
    });
  }

  /** A PDF or an attached file, read with the session and opened by the browser. */
  protected async print(url: string, name: string): Promise<void> {
    const here = this.calls.watch();
    this.error.set(null);
    try {
      openBlob(await firstValueFrom(this.api.file(url)), name);
    } catch (e) {
      const said = await withParsedBlobError(e);
      if (here()) this.error.set(said instanceof HttpErrorResponse ? this.errors.messageFor(said) : 'تعذّر فتح الملف.');
    }
  }

  protected period(type: PeriodType, date: string | null): string {
    return type === 'Open' ? 'مفتوحة حتى الإرجاع' : formatDateOnly(date);
  }
  protected fileKind(kind: string): string {
    return kind === 'Pledge' ? 'إقرار' : kind === 'Photo' ? 'صورة' : 'محضر';
  }
  protected devices(n: number): string {
    return n === 1 ? 'جهاز واحد' : countAr(n, 'جهاز', 'جهازان', 'أجهزة', 'جهازًا');
  }
}
