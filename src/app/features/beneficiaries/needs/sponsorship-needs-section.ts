import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { catchError, firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import type { FamilySponsorshipNeed } from '@data/beneficiaries/models/sponsorship-need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { SponsorshipNeedsApiService } from '@data/beneficiaries/sponsorship-needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { isMoney } from '@util/money';
import { ToastBus } from '@util/toast-bus';
import { selectableUnder } from './need-view';
import { safeRxResource } from '@util/safe-resource';

type ManualStatus = 'Open' | 'Waiting' | 'InProgress' | 'Cancelled';

/** Need status words on sponsorship lines (contract; D-8: «مكفول» = InProgress). */
const STATUS_AR: Readonly<Record<string, string>> = { Open: 'مفتوح', Waiting: 'انتظار', InProgress: 'مكفول', Fulfilled: 'تم', Cancelled: 'ملغى' };
const STATUS_VARIANT: Readonly<Record<string, PillVariant>> = { Open: 'info', Waiting: 'warning', InProgress: 'success', Fulfilled: 'neutral', Cancelled: 'neutral' };
const MANUAL: readonly ManualStatus[] = ['Open', 'Waiting', 'InProgress', 'Cancelled'];
/** D-26: the API needs a note (≥ 3) for Waiting / Cancelled. */
const MANUAL_NOTE = 'تغيير يدوي من بنود الكفالة';

interface AddDraft {
  categoryId: string;
  beneficiaryId: string;
  monthlyAmount: number | null;
  priority: 'Normal' | 'Urgent';
}
const EMPTY_ADD: AddDraft = { categoryId: '', beneficiaryId: '', monthlyAmount: null, priority: 'Normal' };

/**
 * SPM (plan §3.1, UI spec §7): the household's «بنود الكفالة» - above the other needs in «الاحتياجات». Read
 * `GET /api/families/{id}/sponsorship-needs` (money - coverage - null without `Finance.Sponsorships.View`). «+ بند كفالة» and
 * «تغيير الحالة» need `Inventory.Beneficiaries.Update`; the status changes only by hand. «تحويل إلى كفالة» needs
 * `Finance.Sponsorships.Manage` and opens Finance's form through its route preset (D-21). Every save re-reads the list.
 */
@Component({
  selector: 'app-sponsorship-needs-section',
  imports: [AmsButton, AmsDate, AmsDialog, AmsQuickCreate, AmsEmpty, AmsField, AmsPill, RouterLink],
  template: `
    <section class="spn" data-testid="sponsorship-needs">
      <header class="spn__head">
        <div>
          <h2>بنود الكفالة</h2>
          <p class="muted-inline">الحالة تُغيَّر يدويًا فقط</p>
        </div>
        @if (canEdit()) {
          <ams-button variant="primary" size="sm" (click)="openAdd()" data-testid="spn-add">+ بند كفالة</ams-button>
        }
      </header>

      @if (list.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل بنود الكفالة.</p>
      }
      @for (n of rows(); track n.line.id) {
        <article class="spn-card" [attr.data-testid]="'spn-card-' + n.line.id">
          <div class="spn-card__title">
            <b>{{ n.line.categoryNameAr }}</b>
            <ams-pill [variant]="statusVariant(n.line.status)" [attr.data-testid]="'spn-status-' + n.line.id">{{ statusAr(n.line.status) }}</ams-pill>
            @if (n.line.priority === 'Urgent') {
              <ams-pill variant="danger">عاجل</ams-pill>
            }
          </div>
          <p class="spn-card__meta muted-inline">
            {{ n.line.beneficiaryNameAr ? 'الفرد: ' + n.line.beneficiaryNameAr : 'لكل الأسرة' }} · المبلغ الشهري: <span class="amt">{{ money(n.line.monthlyAmount) }}</span> · منذ <ams-date [value]="n.line.requestedOn" />
          </p>
          @if (n.covered !== null) {
            <div class="spn-bar">
              <span class="spn-bar__text" [attr.data-testid]="'spn-covered-' + n.line.id">مغطّى <span class="amt">{{ money(n.covered) }}</span> من <span class="amt">{{ money(n.line.monthlyAmount) }}</span></span>
              <span class="spn-bar__track" aria-hidden="true"><span class="spn-bar__fill" [class.full]="percent(n) >= 100" [style.width.%]="percent(n)"></span></span>
              <span class="amt" dir="ltr">{{ percent(n) }}%</span>
            </div>
          }
          <p class="spn-card__links">
            @if (n.sponsorships.length) {
              كفالات مرتبطة:
              @for (s of n.sponsorships; track s.sponsorshipId; let last = $last) {
                <a [routerLink]="['/finance/sponsorships', s.sponsorshipId]" [attr.data-testid]="'spn-link-' + s.sponsorshipId"><span dir="ltr">{{ s.number }}</span> · {{ firstName(s.sponsorNameAr) }}@if (n.covered !== null) { · <span class="amt">{{ money(s.monthlyAmount) }}</span> }</a>@if (!last) { ، }
              }
            } @else {
              <span class="muted-inline">لا توجد كفالات مرتبطة.</span>
            }
          </p>
          <div class="spn-card__actions">
            @if (canEdit()) {
              <ams-button variant="secondary" size="sm" (click)="openStatus(n)" [attr.data-testid]="'spn-change-status-' + n.line.id">تغيير الحالة</ams-button>
            }
            @if (canConvert() && n.line.status !== 'Cancelled' && n.line.status !== 'Fulfilled') {
              <ams-button variant="primary" size="sm" (click)="convert(n)" [attr.data-testid]="'spn-convert-' + n.line.id">تحويل إلى كفالة</ams-button>
            }
          </div>
        </article>
      } @empty {
        @if (!list.isLoading()) {
          <ams-empty message="لا توجد بنود كفالة لهذا المستفيد." />
        }
      }
    </section>

    <ams-quick-create [(open)]="addOpen" title="إضافة بند كفالة" [subtitle]="familyName()" saveLabel="حفظ البند" [busy]="busy()" [dirty]="addDirty()" testId="spn-add-dialog" (saved)="saveAdd()">
      <div class="dlg-form">
        <ams-field label="نوع الكفالة" kind="select" [options]="categoryOptions()" [value]="add().categoryId" [error]="errors()['categoryId'] ?? null" hint="من فئات شجرة الاحتياجات المعلَّمة «قابل للكفالة»." (valueChange)="patch('categoryId', $any($event) ?? '')" data-testid="spn-category" />
        <ams-field label="الفرد" kind="select" [options]="personOptions()" [value]="add().beneficiaryId" (valueChange)="patch('beneficiaryId', $any($event) ?? '')" data-testid="spn-person" />
        <ams-field label="المبلغ الشهري المطلوب" kind="number" [step]="0.01" [minValue]="0" [value]="add().monthlyAmount" [error]="errors()['monthlyAmount'] ?? null" (valueChange)="patch('monthlyAmount', $any($event))" data-testid="spn-amount" />
        <p class="note">يُسجَّل البند بحالة «انتظار» ويظهر في «احتياجات بانتظار كافل».</p>
        @if (noCategories()) {
          <p class="field-warning" role="status">لا توجد فئات معلَّمة «قابل للكفالة» في شجرة الاحتياجات.</p>
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="spn-error">{{ e }}</p>
        }
      </div>
      <div qcDetails class="dlg-form">
        <ams-field label="الأولوية" kind="select" [options]="priorityOptions" [value]="add().priority" (valueChange)="patch('priority', $any($event) ?? 'Normal')" data-testid="spn-priority" />
      </div>
    </ams-quick-create>

    <ams-dialog [(open)]="statusOpen" title="تغيير حالة البند" [subtitle]="statusTarget()?.line?.categoryNameAr ?? null" size="sm" saveLabel="حفظ" [busy]="busy()" [dirty]="statusDirty()" testId="spn-status-dialog" (saved)="saveStatus()">
      <div class="dlg-form">
        <fieldset class="radios">
          <legend class="sr-only">الحالة</legend>
          @for (s of manual; track s) {
            <label class="radio-row">
              <input type="radio" name="spn-status" [value]="s" [checked]="newStatus() === s" (change)="newStatus.set(s)" [attr.data-testid]="'spn-status-opt-' + s" />
              {{ statusAr(s) }}
            </label>
          }
        </fieldset>
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="spn-status-error">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrls: ['../family-shared.scss', './needs.scss'],
  styles: `
    .spn { display: flex; flex-direction: column; gap: var(--s3); min-width: 0; }
    .spn__head { display: flex; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; gap: var(--s2); }
    .spn__head h2 { margin: 0; font-size: var(--fs-card); color: var(--heading); }
    .spn-card {
      display: flex; flex-direction: column; gap: var(--s2); padding: var(--s3) var(--s4); min-width: 0;
      border: 1px solid var(--border); border-radius: var(--r-md); background: var(--surface);
    }
    .spn-card__title { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
    .spn-card__meta, .spn-card__links { margin: 0; overflow-wrap: anywhere; }
    .spn-card__links { font-size: var(--fs-sm); }
    .spn-card__links a { color: var(--accent-fg); font-weight: 600; }
    .spn-card__actions { display: flex; flex-wrap: wrap; gap: var(--s2); }
    .spn-bar { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; font-size: var(--fs-sm); }
    .spn-bar__track { flex: 1 1 120px; height: 8px; border-radius: var(--r-pill); background: var(--subsurface); overflow: hidden; }
    .spn-bar__fill { display: block; height: 100%; background: var(--accent); }
    .spn-bar__fill.full { background: var(--success); }
    .amt { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .radios { border: 0; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
    .radio-row { display: flex; align-items: center; gap: var(--s2); cursor: pointer; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  `,
})
export class SponsorshipNeedsSection {
  private readonly api = inject(SponsorshipNeedsApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);

  readonly familyId = input.required<string>();
  readonly familyName = input<string | null>(null);
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly readOnly = input(false);
  /** Bumped by the needs list after its own saves (a sponsorship line can be edited there too). */
  readonly refresh = input(0);
  /** A sponsorship line is also a need line: the needs list below re-reads on this. */
  readonly changed = output<void>();

  protected readonly money = money;
  protected readonly manual = MANUAL;
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly canConvert = computed(() => !this.readOnly() && this.permissions.has(FinancePermissions.Sponsorships.Manage));

  protected readonly list = safeRxResource({ params: () => ({ id: this.familyId(), t: this.refresh() }), stream: ({ params }) => this.api.forFamily(params.id) });
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));

  /** The «نوع الكفالة» options: selectable active nodes under the roots flagged «قابل للكفالة» - read when the dialog opens. */
  private readonly treeWanted = signal(false);
  private readonly tree = safeRxResource({
    params: () => (this.treeWanted() ? true : null),
    stream: ({ params }) => (params ? this.needsApi.pickerTree().pipe(catchError(() => of([] as readonly NeedCategoryNode[]))) : of(null)),
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.tree.value() ?? [])
      .filter((r) => r.isActive && r.isSponsorable === true)
      .flatMap((r) => selectableUnder(r))
      .map((f) => ({ value: f.node.id, label: f.path })),
  );
  protected readonly noCategories = computed(() => this.tree.hasValue() && this.tree.value() !== null && this.categoryOptions().length === 0);
  protected readonly personOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الأسرة' },
    ...this.people()
      .filter((p) => p.status === 'Active')
      .map((p) => ({ value: p.id, label: `${p.fullNameAr} (${p.relationAr})` })),
  ]);
  protected readonly priorityOptions: readonly FieldOption[] = [
    { value: 'Normal', label: 'عادي' },
    { value: 'Urgent', label: 'عاجل' },
  ];

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly errors = signal<Readonly<Record<string, string>>>({});

  // ─── «إضافة بند كفالة» ──────────────────────────────────────────────────────────────────────────────────────────
  protected readonly addOpen = signal(false);
  protected readonly add = signal<AddDraft>(EMPTY_ADD);
  protected readonly addDirty = computed(() => JSON.stringify(this.add()) !== JSON.stringify(EMPTY_ADD));
  protected openAdd(): void {
    this.treeWanted.set(true);
    this.add.set(EMPTY_ADD);
    this.errors.set({});
    this.error.set(null);
    this.addOpen.set(true);
  }
  protected patch<K extends keyof AddDraft>(key: K, value: AddDraft[K]): void {
    this.add.set({ ...this.add(), [key]: value });
    if (this.errors()[key]) this.errors.set({ ...this.errors(), [key]: '' });
  }
  protected async saveAdd(): Promise<void> {
    const d = this.add();
    const e: Record<string, string> = {};
    if (!d.categoryId) e['categoryId'] = 'اختر نوع الكفالة.';
    if (d.monthlyAmount === null) e['monthlyAmount'] = 'أدخل المبلغ الشهري.';
    else if (!(d.monthlyAmount > 0) || !isMoney(d.monthlyAmount)) e['monthlyAmount'] = 'أدخل مبلغًا أكبر من صفر.';
    this.errors.set(e);
    if (Object.keys(e).length) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.add(this.familyId(), { categoryId: d.categoryId, beneficiaryId: d.beneficiaryId || null, monthlyAmount: d.monthlyAmount!, priority: d.priority }),
      );
      this.toast.show('تم تسجيل بند الكفالة بحالة «انتظار»', 'success');
      this.addOpen.set(false);
      this.afterSave();
    } catch (error: unknown) {
      this.serverError(error, { 'Need.NotSponsorable': 'categoryId' });
    } finally {
      this.busy.set(false);
    }
  }

  // ─── «تغيير الحالة» ─────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly statusOpen = signal(false);
  protected readonly statusTarget = signal<FamilySponsorshipNeed | null>(null);
  protected readonly newStatus = signal<ManualStatus | null>(null);
  protected readonly statusDirty = computed(() => this.newStatus() !== (this.statusTarget()?.line.status ?? null));
  protected openStatus(n: FamilySponsorshipNeed): void {
    this.statusTarget.set(n);
    this.newStatus.set((MANUAL as readonly string[]).includes(n.line.status) ? (n.line.status as ManualStatus) : null);
    this.error.set(null);
    this.statusOpen.set(true);
  }
  protected async saveStatus(): Promise<void> {
    const n = this.statusTarget();
    const s = this.newStatus();
    if (!n) return;
    if (!s) {
      this.error.set('اختر الحالة.');
      return;
    }
    if (s === n.line.status) {
      this.statusOpen.set(false);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.changeStatus(n.line.id, s, s === 'Waiting' || s === 'Cancelled' ? MANUAL_NOTE : null));
      this.toast.show(`تم تغيير الحالة إلى «${STATUS_AR[s]}»`, 'success');
      this.statusOpen.set(false);
      this.afterSave();
    } catch (error: unknown) {
      this.serverError(error, {});
    } finally {
      this.busy.set(false);
    }
  }

  // ─── «تحويل إلى كفالة» (Finance's form, route preset - D-21) ───────────────────────────────────────────────────
  protected convert(n: FamilySponsorshipNeed): void {
    void this.router.navigate(['/finance/sponsorships'], { queryParams: { tab: 'dashboard', convert: n.line.id, familyId: this.familyId() } });
  }

  /** A dialog open on one household never stays open on the next. */
  private readonly resetOnFamily = effect(() => {
    if (!this.familyId()) return;
    untracked(() => {
      this.addOpen.set(false);
      this.statusOpen.set(false);
    });
  });

  protected statusAr(s: string): string {
    return STATUS_AR[s] ?? s;
  }
  protected statusVariant(s: string): PillVariant {
    return STATUS_VARIANT[s] ?? 'neutral';
  }
  protected percent(n: FamilySponsorshipNeed): number {
    const need = n.line.monthlyAmount;
    if (!need || n.covered === null) return 0;
    return Math.min(100, Math.round((n.covered / need) * 100));
  }
  protected firstName(name: string): string {
    return name.trim().split(/\s+/)[0] ?? name;
  }

  private afterSave(): void {
    this.list.reload();
    this.changed.emit();
  }

  private serverError(error: unknown, fields: Readonly<Record<string, string>>): void {
    if (!(error instanceof HttpErrorResponse)) {
      this.error.set('حدث خطأ.');
      return;
    }
    const msg = this.errorDisplay.messageFor(error);
    const code = (error.error as { title?: string } | null)?.title ?? '';
    const field = fields[code];
    if (field) this.errors.set({ ...this.errors(), [field]: msg });
    else this.error.set(msg);
  }
}
