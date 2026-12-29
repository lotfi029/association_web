import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, from, map } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendableUnitDetail, UnitHolder } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { pageThrough } from '@util/page-through';
import { safeRxResource } from '@util/safe-resource';
import { DeviceForms } from './device-forms';
import { type DeviceForm, deviceSteps } from './device-rules';
import type { LendingTab } from './lending-address';
import { unitStatusVariant, warehouseNames } from './lending-shared';
import { RetirementCreate } from './retirement-create';

const TABS: readonly { readonly id: LendingTab; readonly label: string }[] = [
  { id: 'now', label: 'الجهاز' },
  { id: 'log', label: 'السجل' },
];

/**
 * One device (association_docs#245), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page
 * (`/inventory/lending/devices/<id>`): where it is, who has it, and its history.
 */
@Component({
  selector: 'app-device-window',
  imports: [AmsButton, AmsDrawer, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, DeviceForms, NgTemplateOutlet, RetirementCreate, RouterLink],
  template: `
    <ng-template #status let-u>
      <ams-pill [variant]="variant(u.status)">{{ enumLabel('unitStatus', u.status) }}</ams-pill>
    </ng-template>
    <ng-template #meta let-u>جهاز <bdi dir="ltr">{{ u.unitNumber }}</bdi></ng-template>

    <ng-template #mainAction>
      @if (steps().main; as main) {
        <ams-button variant="primary" (click)="start(main.form)" [attr.data-testid]="'lnd-unit-' + main.form">{{ main.label }}</ams-button>
      } @else if (steps().request; as request) {
        <ams-button variant="primary" (click)="openRequest(request)" data-testid="lnd-unit-request">فتح طلب التكهين</ams-button>
      }
    </ng-template>
    <ng-template #otherActions>
      @for (s of steps().others; track s.form) {
        <ams-button (click)="start(s.form)" [attr.data-testid]="'lnd-unit-' + s.form">{{ s.label }}</ams-button>
      }
      @if (steps().retire) {
        <ams-button (click)="retire()" data-testid="lnd-unit-retire">طلب تكهين</ams-button>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="unit()?.productNameAr ?? ''" backLabel="الأجهزة" backLink="/inventory/lending" [backQuery]="{ tab: 'units' }">
        @if (unit(); as u) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: u }" />
        }
        @if (unit(); as u) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: u }" /></span>
        }
        @if (unit()) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" />
        }
        @if (unit()) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="device" [open]="!!deviceId()" [title]="unit()?.productNameAr ?? 'جهاز'" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" [tabs]="tabs" [activeTabId]="tab()" (activeTabIdChange)="tabChange.emit($event)" (closed)="closed.emit()">
      @if (unit(); as u) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: u }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: u }" /></span>
        </div>
      }
      <div class="record" data-testid="lnd-unit-page">
        @if (unit() && tab() === 'log') {
          @if (history.hasValue()) {
            <ol class="log" data-testid="lnd-unit-history">
              @for (e of history.value() ?? []; track e.id) {
                <li>
                  <strong>{{ e.eventTypeAr }}</strong>
                  <span class="under">{{ formatInstantCairo(e.occurredAtUtc) }}@if (e.documentNumber) { · <bdi dir="ltr">{{ e.documentNumber }}</bdi>}</span>
                  <span class="under">{{ enumLabel('unitStatus', e.statusAfter) }} · {{ enumLabel('unitCondition', e.conditionAfter) }}</span>
                  @if (e.familyId) {
                    <span class="under">الأسرة: {{ e.familyNameAr ?? '—' }}</span>
                  }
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
          <dl class="facts" data-testid="dev-facts">
            @if (d.unit.holder; as h) {
              <dt>لدى</dt>
              <dd>
                @if (canOpenFamily()) {
                  <a [routerLink]="['/beneficiaries', h.familyId, 'lendings']" data-testid="lnd-holder-link">{{ h.familyNameAr ?? '—' }}</a>
                } @else {
                  {{ h.familyNameAr ?? '—' }}
                }
                @if (h.memberNameAr) {
                  <span class="under">{{ h.memberNameAr }}</span>
                }
                @if (h.familyNumber) {
                  <span class="under"><bdi dir="ltr">{{ h.familyNumber }}</bdi></span>
                }
              </dd>
              <dt>الإعارة</dt>
              <dd><a routerLink="/inventory/lending" [queryParams]="{ tab: 'lendings', open: h.lendingId }"><bdi dir="ltr">{{ h.lendingNumber }}</bdi></a></dd>
              <dt>موعد الإرجاع</dt>
              <dd>{{ until(h) }}</dd>
            }
            @for (f of facts(); track f.label) {
              <dt>{{ f.label }}</dt>
              <dd>
                @if (f.code) {
                  <bdi dir="ltr">{{ f.text }}</bdi>
                } @else {
                  {{ f.text }}
                }
              </dd>
            }
            <dt>الصنف</dt>
            <dd>
              @if (canOpenItem()) {
                <a [routerLink]="['/inventory/items', d.unit.productId]">{{ d.unit.productNameAr }}</a>
              } @else {
                {{ d.unit.productNameAr }}
              }
            </dd>
            <dt>المستند المصدر</dt>
            <dd>
              @if (d.sourceDocumentId && canOpenDocument()) {
                <a [routerLink]="['/inventory/documents', d.sourceDocumentId]" data-testid="lnd-unit-source"><bdi dir="ltr">{{ d.sourceDocumentNumber ?? '—' }}</bdi></a>
              } @else {
                <bdi dir="ltr">{{ d.sourceDocumentNumber ?? '—' }}</bdi>
              }
            </dd>
          </dl>
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note">هذا الجهاز غير موجود أو خارج مخازنك.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الجهاز." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && hasSteps()) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" />
          <ng-container [ngTemplateOutlet]="otherActions" />
        </div>
      }
    </ams-drawer>
    <app-device-forms (done)="onDone()" />
    <app-retirement-create (created)="onDone()" />
  `,
  styleUrl: './lending-window.scss',
})
export class DeviceWindow {
  private readonly api = inject(LendingApiService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly reference = inject(ReferenceStore);
  private readonly warehouse = warehouseNames();

  readonly deviceId = input<string | null>(null);
  /** Rendered on the device's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  /** «الجهاز» or «السجل»; who opens the window keeps it in the address. */
  readonly tab = input<LendingTab>('now');
  readonly tabChange = output<string>();
  readonly closed = output<void>();
  /** Something was done here: the list reads itself again. */
  readonly changed = output<void>();

  protected readonly tabs = TABS;
  protected readonly formatInstantCairo = formatInstantCairo;

  /** Its own page, on the same tab. */
  protected readonly pageLink = computed(() => {
    const page = this.inPage() ? null : recordPageLink('device', this.deviceId(), (p) => this.permissions.has(p));
    return page && this.tab() === 'log' ? `${page}?at=log` : page;
  });
  protected readonly variant = unitStatusVariant;
  protected readonly enumLabel = enumLabel;
  protected readonly canOpenFamily = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));
  protected readonly canOpenItem = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  protected readonly canOpenDocument = computed(() => this.permissions.has(InventoryPermissions.StockEntries.View));

  protected readonly detail = safeRxResource({
    params: () => this.deviceId() ?? undefined,
    stream: ({ params }) => this.api.unit(params),
  });
  protected readonly d = computed((): LendableUnitDetail | null => (this.detail.hasValue() ? (this.detail.value() ?? null) : null));
  protected readonly unit = computed(() => this.d()?.unit ?? null);

  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  /** What it may be asked for now, by this person. */
  protected readonly steps = computed(() =>
    deviceSteps(this.d(), { manage: this.permissions.has(InventoryPermissions.Lending.Manage), retire: this.permissions.has(InventoryPermissions.Retirement.Request) }),
  );
  protected readonly hasSteps = computed(() => {
    const s = this.steps();
    return !!s.main || !!s.request || s.retire || s.others.length > 0;
  });
  protected openRequest(id: string): void {
    void this.router.navigate(['/inventory/lending'], { queryParams: { tab: 'retirement', open: id } });
  }
  private readonly forms = viewChild.required(DeviceForms);
  protected start(form: DeviceForm): void {
    const u = this.unit();
    if (u) this.forms().start(form, u);
  }
  protected onDone(): void {
    this.detail.reload();
    if (this.tab() === 'log') this.history.reload();
    this.changed.emit();
  }
  private readonly newRequest = viewChild.required(RetirementCreate);
  protected retire(): void {
    const u = this.unit();
    if (u) this.newRequest().start(u);
  }

  /** Every step, the oldest first; read when its tab is opened. */
  protected readonly history = safeRxResource({
    params: () => (this.tab() === 'log' ? (this.deviceId() ?? undefined) : undefined),
    stream: ({ params }) => from(pageThrough((page, pageSize) => firstValueFrom(this.api.unitHistory(params, page, pageSize)), { firstPage: 0 })).pipe(map((all) => all.items)),
  });

  protected readonly facts = computed<readonly { readonly label: string; readonly text: string; readonly code?: boolean }[]>(() => {
    const d = this.d();
    if (!d) return [];
    const u = d.unit;
    return [
      ...(u.warehouseId ? [{ label: 'المخزن', text: this.warehouse(u.warehouseId) }] : []),
      { label: 'الحالة الفنية', text: enumLabel('unitCondition', u.condition) },
      { label: 'الرقم التسلسلي', text: u.serialNumber ?? '—', code: true },
      { label: 'دخل في', text: formatDateOnly(u.acquiredOn) },
      { label: 'جاء من', text: u.supplierId ? (this.reference.suppliers().get(u.supplierId)?.nameAr ?? '—') : 'غير منسوب' },
      { label: 'مرات الإعارة', text: String(u.timesLent) },
      ...(d.notes ? [{ label: 'ملاحظات', text: d.notes }] : []),
    ];
  });

  constructor() {
    effect(() => {
      const supplier = this.unit()?.supplierId;
      if (supplier) this.reference.resolveSuppliers([supplier]);
    });
  }

  protected until(h: UnitHolder): string {
    return h.periodType === 'Open' ? 'مفتوحة حتى الإرجاع' : formatDateOnly(h.expectedReturnDate);
  }
}
