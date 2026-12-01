import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnPendingItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { queryValue, useOpenParam } from '../spn-open-param';
import { PAGE_SIZE, httpError, needStatusVariant, options, spnLabel } from '../spn-shared';
import { SpnNeedForm } from './spn-need-form';
import { SpnNeedWindow } from './spn-need-window';

/** SPN «الاحتياجات» (`/api/spn/needs`): the decisions waiting for the caller, the needs list, the form and the need window. */
@Component({
  selector: 'app-spn-needs-tab',
  imports: [AmsButton, AmsCard, AmsDate, AmsEmpty, AmsField, AmsPager, AmsPill, AmsReasonDialog, SpnNeedForm, SpnNeedWindow],
  template: `
    @if (canApprove() && pending.value()?.length) {
      <ams-card heading="بانتظار قرارك">
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-pending">
            <thead><tr><th>الاحتياج</th><th>الأسرة</th><th>الطلب</th><th>المبلغ</th><th>يسري من</th><th></th></tr></thead>
            <tbody>
              @for (p of pending.value(); track p.needId + (p.costId ?? '')) {
                <tr>
                  <td><button class="linkbtn" (click)="open.show(p.needId)" dir="ltr">{{ p.needNumber }}</button> {{ p.titleAr }}</td>
                  <td>{{ p.familyNameAr }}</td>
                  <td>{{ p.costId ? 'تغيير ' + label('spnCostKind', p.costKind) : 'احتياج جديد' }}@if (p.reason) { — {{ p.reason }} }</td>
                  <td class="num">{{ p.amount === null ? '—' : money(p.amount) }}</td>
                  <td>@if (p.effectiveFrom) { <ams-date [value]="p.effectiveFrom" /> } @else { — }</td>
                  <td class="actions">
                    @if (p.canDecide) {
                      <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="decide(p, true)">اعتماد</ams-button>
                      <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="refusing.set(p)">{{ p.costId ? 'رفض' : 'إرجاع' }}</ams-button>
                    } @else {
                      <span class="muted">أرسلته أنت — يعتمده شخص آخر</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </ams-card>
    }

    <div class="toolbar">
      <ams-field label="بحث" placeholder="الرقم، العنوان، الأسرة" [value]="search()" (valueChange)="setSearch($event)" />
      <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="setFilter(status, $event)" />
      <ams-field kind="select" label="الطبيعة" [options]="natureOptions" [value]="nature()" (valueChange)="setFilter(nature, $event)" />
      <label class="check"><input type="checkbox" [checked]="unassigned()" (change)="unassigned.set($any($event.target).checked); page.set(1)" /> بلا كفيل فقط</label>
      <span class="spacer"></span>
      @if (canManage()) {
        <ams-button variant="primary" (click)="openCreate()" data-testid="spn-need-new">احتياج جديد</ams-button>
      }
    </div>

    @if (list.value(); as l) {
      @if (l.items.length) {
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-needs">
            <thead><tr><th>الرقم</th><th>العنوان</th><th>الأسرة</th><th>الفرد</th><th>النوع</th><th>الطبيعة</th><th>الاستحقاق</th><th>التكلفة</th><th>الكفالة</th><th>الحالة</th></tr></thead>
            <tbody>
              @for (n of l.items; track n.id) {
                <tr>
                  <td><button class="linkbtn" (click)="open.show(n.id)" dir="ltr">{{ n.number }}</button></td>
                  <td>{{ n.titleAr }}</td>
                  <td>{{ n.familyNameAr }}</td>
                  <td>{{ n.beneficiaryNameAr ?? '—' }}</td>
                  <td>{{ label('spnNeedKind', n.kind) }}@if (n.durationNameAr) { ({{ n.durationNameAr }}) }</td>
                  <td>{{ label('spnNature', n.nature) }}</td>
                  <td><ams-date [value]="n.dueDate" /></td>
                  <td class="num">{{ n.currentAmount === null ? '—' : money(n.currentAmount) }}</td>
                  <td>{{ n.sponsorshipNumber ?? '—' }}</td>
                  <td><ams-pill [variant]="statusVariant(n.status)">{{ label('spnNeedStatus', n.status) }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <ams-pager [page]="page()" [pageSize]="pageSize()" [totalCount]="l.totalCount" (pageChanged)="page.set($event.page); pageSize.set($event.pageSize)" />
      } @else {
        <ams-empty message="لا احتياجات مطابقة." />
      }
    } @else if (list.error()) {
      <p class="error" role="alert">تعذّر تحميل الاحتياجات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

    <app-spn-need-form [(open)]="formOpen" [needId]="formNeedId()" [presetFamilyId]="presetFamily" (saved)="afterSave($event)" />
    <app-spn-need-window [open]="!!open.id()" (openChange)="!$event && open.close()" [needId]="open.id()" (changed)="refresh()" (edit)="editNeed($event)" />
    <ams-reason-dialog [open]="!!refusing()" (openChange)="!$event && refusing.set(null)" [title]="refusing()?.costId ? 'رفض التكلفة' : 'إرجاع الاحتياج'" fieldLabel="السبب" confirmLabel="تأكيد" (confirmed)="refuse($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnNeedsTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = needStatusVariant;
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly canApprove = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorNeeds.Approve));

  protected readonly open = useOpenParam();
  protected readonly presetFamily = queryValue('familyId');

  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...options('spnNeedStatus', ['Draft', 'PendingApproval', 'Approved', 'Sponsored', 'Ended', 'Cancelled'])];
  protected readonly natureOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnNature', ['Cash', 'Goods'])];
  protected readonly search = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  protected readonly nature = signal<string | null>('');
  protected readonly unassigned = signal(false);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);
  private readonly searchDebounced = signal<string | null>('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly list = safeRxResource({
    params: () => ({
      search: this.searchDebounced(),
      status: this.status(),
      nature: this.nature(),
      unassigned: this.unassigned() || null,
      familyId: this.presetFamily,
      page: this.page() - 1,
      pageSize: this.pageSize(),
    }),
    stream: ({ params }) => this.api.needs(params),
  });
  protected readonly pending = safeRxResource({ params: () => ({ on: this.canApprove() }), stream: () => this.api.pending() });

  protected readonly formOpen = signal(false);
  protected readonly formNeedId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly refusing = signal<SpnPendingItem | null>(null);

  constructor() {
    openOnNewParam(() => this.canManage(), () => true, () => this.openCreate(), ['familyId']);
  }

  protected setSearch(value: string | null): void {
    this.search.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.searchDebounced.set(value);
      this.page.set(1);
    }, 300);
  }

  protected setFilter(target: { set(v: string | null): void }, value: string | null): void {
    target.set(value);
    this.page.set(1);
  }

  protected openCreate(): void {
    this.formNeedId.set(null);
    this.formOpen.set(true);
  }

  protected editNeed(id: string): void {
    this.formNeedId.set(id);
    this.formOpen.set(true);
  }

  protected afterSave(id: string): void {
    this.refresh();
    this.open.show(id);
  }

  protected refresh(): void {
    this.list.reload();
    if (this.canApprove()) this.pending.reload();
  }

  protected decide(p: SpnPendingItem, approve: boolean, note: string | null = null): void {
    this.busy.set(true);
    const call = p.costId
      ? this.api.decideCost(p.costId, approve, note)
      : approve
        ? this.api.approveNeed(p.needId, note)
        : this.api.returnNeed(p.needId, note ?? '');
    firstValueFrom(call)
      .then(() => {
        this.toast.show(approve ? 'اعتُمد.' : p.costId ? 'رُفضت التكلفة.' : 'أُرجع الاحتياج مسودةً.', 'success');
        this.refresh();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.', 'danger');
      })
      .finally(() => this.busy.set(false));
  }

  protected refuse(reason: string): void {
    const p = this.refusing();
    this.refusing.set(null);
    if (p) this.decide(p, false, reason);
  }
}
