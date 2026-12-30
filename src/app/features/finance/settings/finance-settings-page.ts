import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { FinanceSettingsApiService } from '@data/finance/finance-settings-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { CHECK_AFTER_DAYS_BOUNDS, FINANCE_SETTING_KEYS, FINANCE_SETTING_NO_DATE, FinanceSettingItem } from '@data/finance/models/finance-setting.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';
import { safeHttpResource } from '@util/safe-resource';

type EditorKind = 'bool' | 'number' | 'money' | 'extensions' | 'account' | 'text';

interface SettingText {
  readonly label: string;
  readonly group: string;
  readonly description: string;
  readonly editor: EditorKind;
  readonly order: number;
}

/**
 * W8 (prototype v3.5 `vFSet`): the Arabic name, group and description of each key — the API's `description` is English
 * and the raw key is never rendered. A key the server adds later reads «إعداد آخر» with no description. The server
 * validates and normalizes each value (`UpdateFinanceSettingHandler`): the bool is stored lower-case `true`/`false`.
 */
const SETTING_TEXT: Record<string, SettingText> = {
  [FINANCE_SETTING_KEYS.NeedsDefaultAccountId]: {
    label: 'الحساب الافتراضي للاحتياجات',
    group: 'الاحتياجات',
    description: 'يبدأ به كل احتياج مالي جديد، ويغيّره من لديه صلاحية الحركات المالية. بدونه يبقى الاحتياج بانتظار المالية.',
    editor: 'account',
    order: 0,
  },
  [FINANCE_SETTING_KEYS.RequireDifferentApprover]: {
    label: 'منع اعتماد المنشئ لمستنده',
    group: 'الاعتماد',
    description: 'نعم: لا يعتمد المستند من أنشأه (مراجع آخر إلزامي). لا: يجوز لمن يملك صلاحية الاعتماد اعتماد مستند أنشأه. ينطبق على الحركات والتسويات.',
    editor: 'bool',
    order: 1,
  },
  [FINANCE_SETTING_KEYS.SponsorshipGraceDays]: {
    label: 'مهلة التأخر (يوم)',
    group: 'الكفالات',
    description: 'أيام بعد بداية الشهر قبل أن يُعد غير المسدد متأخرًا (من 0 إلى 365؛ 0 = متأخر من أول يوم). يمكن تخصيصها لكل كفيل.',
    editor: 'number',
    order: 2,
  },
  [FINANCE_SETTING_KEYS.SponsorshipsMonthSwitchDay]: {
    label: 'يوم الانتقال للشهر التالي',
    group: 'الكفالات',
    description: 'بعد هذا اليوم يُعرض الشهر التالي إذا اكتمل دفع الشهر الحالي (من 1 إلى 28).',
    editor: 'number',
    order: 3,
  },
  [FINANCE_SETTING_KEYS.AttachmentMaxMb]: {
    label: 'الحد الأقصى لحجم المرفق (م.ب)',
    group: 'المرفقات',
    description: 'أكبر حجم لمرفق الحركة المالية (من 1 إلى 50).',
    editor: 'number',
    order: 4,
  },
  [FINANCE_SETTING_KEYS.AttachmentAllowedExtensions]: {
    label: 'أنواع المرفقات المسموحة',
    group: 'المرفقات',
    description: 'أنواع الملفات التي يُقبل رفعها مرفقًا للحركة.',
    editor: 'extensions',
    order: 5,
  },
  [FINANCE_SETTING_KEYS.CashDenominations]: {
    label: 'فئات النقدية في الجرد',
    group: 'الجرد والمطابقة',
    description: 'فئات العملة في جرد الخزينة، مفصولة بفاصلة (مثل 200,100,50). تُرتَّب من الأكبر للأصغر.',
    editor: 'text',
    order: 6,
  },
  [FINANCE_SETTING_KEYS.AccountsCheckAfterDays]: {
    label: 'مهلة الجرد والمطابقة (يوم)',
    group: 'الجرد والمطابقة',
    description: `أيام تمر على الحساب بلا جرد أو مطابقة قبل أن يُطلب، في «نظرة عامة» والإشعارات (من ${CHECK_AFTER_DAYS_BOUNDS.min} إلى ${CHECK_AFTER_DAYS_BOUNDS.max}). الخزينة تُعرض للجرد كل 7 أيام.`,
    editor: 'number',
    order: 7,
  },
};

/** The loan days: the server lists them here too, but they are set in one place, «أيام القرض» of «أنواع التمويل». */
const SET_WITH_THE_LOANS: ReadonlySet<string> = new Set([FINANCE_SETTING_KEYS.LoansDaysToExecution, FINANCE_SETTING_KEYS.LoansLateGraceDays]);

const BOOL_OPTIONS: readonly FieldOption[] = [
  { value: 'true', label: 'نعم' },
  { value: 'false', label: 'لا' },
];

/** The only four types the server accepts (`KnownExtensions`), in Arabic. */
const EXTENSIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: '.pdf', label: 'مستند بي دي إف' },
  { value: '.jpg', label: 'صورة جيه بي جي' },
  { value: '.jpeg', label: 'صورة جيه بيه إي جي' },
  { value: '.png', label: 'صورة بي إن جي' },
];

/**
 * W8 — «إعدادات الحسابات» (`/finance/settings?tab=settings`, `Finance.Settings.Manage`):
 * `GET /api/finance/settings` and one `PUT /settings/{key} {value}` per row (no bulk update), mirroring the Inventory settings page. Each row carries
 * `data-setting="<key>"`; the save button shows only with `Finance.Settings.Manage`.
 */
@Component({
  selector: 'app-finance-settings-page',
  imports: [AmsButton, AmsCard, AmsField, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPageFrame, RouterLink],
  templateUrl: './finance-settings-page.html',
  styleUrls: ['../shared/finance.scss', './finance-settings-page.scss'],
})
export class FinanceSettingsPage implements AsksBeforeLeaving {
  private readonly api = inject(FinanceSettingsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly canUpdate = computed(() => this.permissions.has(FinancePermissions.Settings.Manage));
  protected readonly boolOptions = BOOL_OPTIONS;
  protected readonly extensions = EXTENSIONS;
  protected readonly noDate = FINANCE_SETTING_NO_DATE;

  /** The accounts list needs its own permission; without it the row shows read-only. */
  protected readonly canPickAccount = computed(() => this.canUpdate() && this.permissions.has(FinancePermissions.Transactions.View));
  private readonly accounts = safeHttpResource<readonly AccountLookupItem[]>(() => (this.permissions.has(FinancePermissions.Transactions.View) ? '/api/finance/lookups/accounts' : undefined));
  protected accountOptions(current: string): readonly FieldOption[] {
    const out: FieldOption[] = [{ value: FINANCE_SETTING_NO_DATE, label: 'غير محدد' }, ...(safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` }))];
    if (!out.some((o) => o.value === current)) out.push({ value: current, label: 'حساب محدد' });
    return out;
  }

  protected readonly settings = safeHttpResource<readonly FinanceSettingItem[]>(() => '/api/finance/settings');
  protected readonly items = computed(() =>
    (safeValue(this.settings) ?? [])
      .filter((s) => !SET_WITH_THE_LOANS.has(s.key))
      .sort((a, b) => (SETTING_TEXT[a.key]?.order ?? 99) - (SETTING_TEXT[b.key]?.order ?? 99)),
  );
  /** Who may open the section that holds the loan days is told where they are. */
  protected readonly canSeeLoanDays = computed(() => this.permissions.has(FinancePermissions.Loans.View));
  protected readonly listError = computed(() => {
    const error = this.settings.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected textFor(key: string): SettingText {
    return SETTING_TEXT[key] ?? { label: 'إعداد آخر', group: '—', description: '', editor: 'text', order: 99 };
  }

  private readonly pendingValues = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly savingKey = signal<string | null>(null);
  protected readonly rowError = signal<ReadonlyMap<string, string>>(new Map());

  protected valueFor(item: FinanceSettingItem): string {
    const raw = this.pendingValues().get(item.key) ?? item.value;
    return this.textFor(item.key).editor === 'bool' ? (raw.toLowerCase() === 'true' ? 'true' : 'false') : raw;
  }

  protected setValue(key: string, value: string): void {
    const next = new Map(this.pendingValues());
    next.set(key, value);
    this.pendingValues.set(next);
  }

  protected hasExtension(item: FinanceSettingItem, ext: string): boolean {
    return this.valueFor(item)
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .includes(ext);
  }

  protected toggleExtension(item: FinanceSettingItem, ext: string, checked: boolean): void {
    const current = new Set(
      this.valueFor(item)
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    );
    if (checked) current.add(ext);
    else current.delete(ext);
    this.setValue(
      item.key,
      EXTENSIONS.map((e) => e.value)
        .filter((e) => current.has(e))
        .join(','),
    );
  }

  protected isDirty(item: FinanceSettingItem): boolean {
    const pending = this.pendingValues().get(item.key);
    return pending !== undefined && pending !== item.value;
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about every row. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.savingKey() !== null, changed: this.items().some((item) => this.isDirty(item)) });
  }

  protected async save(item: FinanceSettingItem): Promise<void> {
    const value = this.valueFor(item).trim();
    const errors = new Map(this.rowError());
    errors.delete(item.key);
    if (!value) {
      errors.set(item.key, 'القيمة مطلوبة.');
      this.rowError.set(errors);
      return;
    }
    this.rowError.set(errors);
    this.savingKey.set(item.key);
    try {
      await firstValueFrom(this.api.update(item.key, value));
      this.toast.show('حُفظ الإعداد.', 'success');
      const pending = new Map(this.pendingValues());
      pending.delete(item.key);
      this.pendingValues.set(pending);
      this.settings.reload();
    } catch (error: unknown) {
      const next = new Map(this.rowError());
      next.set(item.key, financeErrorMessage(error, this.errorDisplay));
      this.rowError.set(next);
    } finally {
      this.savingKey.set(null);
    }
  }
}
