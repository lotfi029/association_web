import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { cairoEndOfDayInstant, countAr, todayCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { permissionMatches, permissionModuleAr } from '@util/permission-modules';
import { PermissionApiService } from '../services/permission-api.service';
import type { ExceptionRules, PersonPermission } from './exception-rules';

type Mode = 'give' | 'deny';

/** The reason's column in the API. */
const REASON_MAX = 500;

/**
 * The fields of «استثناء جديد» (association_docs#180); the window around it owns the buttons and calls `submit()`. Giving
 * offers what the person lacks and denying what they have, so every choice changes something. One reason and one last day
 * for all that is chosen, saved all or none. The permissions come last: they are many, and the window is the one thing that scrolls, so
 * nothing to fill in stands behind them. What was chosen stays in sight under them.
 */
@Component({
  selector: 'app-exception-form',
  imports: [AmsCheckList, AmsField, AmsSegmented],
  template: `
    <ams-segmented label="نوع الاستثناء" [options]="modes" [value]="mode()" (valueChange)="setMode($event)" [disabled]="busy()" />
    <ams-field
      label="السبب"
      kind="textarea"
      hint="يظهر في ملفه وفي سجل التغييرات"
      [maxChars]="REASON_MAX"
      [error]="reasonError()"
      [disabled]="busy()"
      [value]="reason()"
      (valueChange)="reason.set($event); reasonError.set(null)"
      data-testid="exception-reason"
    />
    <div class="exc-form__pair">
      <ams-field label="المدة" kind="select" [options]="ends" [disabled]="busy()" [value]="end()" (valueChange)="end.set($event)" data-testid="exception-end" />
      @if (end() === 'date') {
        <ams-field
          label="آخر يوم"
          kind="date"
          hint="يوم كامل، يعود بعده إلى صلاحيات أدواره"
          [minDate]="today"
          [error]="lastDayError()"
          [disabled]="busy()"
          [value]="lastDay()"
          (valueChange)="lastDay.set($event); lastDayError.set(null)"
          data-testid="exception-last-day"
        />
      }
    </div>
    <p class="exc-form__note" data-testid="exception-when">إن كان الموظف داخل النظام الآن، يصله التغيير خلال ربع ساعة على الأكثر.</p>
    <div class="exc-form__pair">
      <ams-field label="ابحث عن الصلاحية" placeholder="مثال: عكس" [value]="search()" (valueChange)="search.set($event)" data-testid="exception-search" />
      <ams-field label="الوحدة" kind="select" [options]="modules()" [value]="module()" (valueChange)="module.set($event)" data-testid="exception-module" />
    </div>
    @if (limited()) {
      <p class="exc-form__note">تظهر الصلاحيات التي تستطيع أنت منحها. بقية الصلاحيات يمنحها مدير النظام.</p>
    }
    <ams-check-list
      label="الصلاحيات"
      [options]="options()"
      [searchAt]="NO_SEARCH"
      [emptyText]="emptyText()"
      [summary]="summary()"
      [whole]="true"
      [error]="listError()"
      [disabled]="busy()"
      [value]="chosen()"
      (valueChange)="picked.set($event)"
    />
  `,
  styleUrl: './exception-form.scss',
})
export class ExceptionForm {
  private readonly api = inject(PermissionApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  readonly employeeId = input.required<string>();
  readonly rules = input.required<ExceptionRules>();
  readonly saved = output<void>();

  protected readonly REASON_MAX = REASON_MAX;
  /** The search is this form's own: it folds the letters and reads the module too. */
  protected readonly NO_SEARCH = Number.POSITIVE_INFINITY;
  protected readonly today = todayCairo();
  protected readonly modes: readonly SegmentOption[] = [
    { value: 'give' satisfies Mode, label: 'منح صلاحية ليست عنده' },
    { value: 'deny' satisfies Mode, label: 'منع صلاحية عنده' },
  ];
  protected readonly ends: readonly FieldOption[] = [
    { value: 'none', label: 'بلا نهاية' },
    { value: 'date', label: 'حتى يوم محدد' },
  ];

  readonly mode = signal<Mode>('give');
  protected readonly picked = signal<readonly string[]>([]);
  protected readonly search = signal('');
  /** Null is every module (the select's empty option). */
  protected readonly module = signal<string | null>(null);
  protected readonly reason = signal('');
  protected readonly end = signal('none');
  protected readonly lastDay = signal('');
  protected readonly tried = signal(false);
  protected readonly reasonError = signal<string | null>(null);
  protected readonly lastDayError = signal<string | null>(null);
  protected readonly refusal = signal<string | null>(null);
  /** Under the permissions, which are also the end of the form. */
  protected readonly listError = computed(() => this.refusal() ?? (this.tried() && !this.chosen().length ? 'اختر صلاحية واحدة على الأقل.' : null));
  readonly busy = signal(false);
  readonly dirty = computed(() => this.chosen().length > 0 || !!this.reason().trim() || !!this.lastDay());

  protected readonly modules = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الوحدات' },
    ...[...new Set(this.rules().all.map((p) => permissionModuleAr(p.entry)))].map((label) => ({ value: label, label })),
  ]);

  private readonly offered = computed<readonly PersonPermission[]>(() => {
    const rules = this.rules();
    return rules.all.filter((p) => (this.mode() === 'deny' ? p.source.isGranted : rules.mayGive(p)));
  });
  /** Some that the person lacks are not this reader's to give. */
  protected readonly limited = computed(() => this.mode() === 'give' && this.offered().length < this.rules().all.filter((p) => !p.source.isGranted).length);

  /** What keeps a permission from working if it is given: a denied one that it needs and that is not given with it. */
  private blocker(permission: string): string | undefined {
    if (this.mode() === 'deny') return undefined;
    return this.rules().deniedNeeds(permission).find((need) => !this.picked().includes(need.permission))?.labelAr;
  }
  /** In the order of the catalog. */
  private readonly choices = computed(() => this.offered().filter(({ entry }) => this.picked().includes(entry.permission) && !this.blocker(entry.permission)));
  protected readonly chosen = computed(() => this.choices().map((p) => p.entry.permission));

  protected readonly options = computed<readonly CheckListOption[]>(() =>
    this.offered().flatMap(({ entry }) => {
      const module = permissionModuleAr(entry);
      const entity = enumLabel('permissionEntity', `${entry.module}.${entry.entity}`);
      if ((this.module() && this.module() !== module) || !permissionMatches(entry, this.search())) return [];
      const blocker = this.blocker(entry.permission);
      return [
        {
          value: entry.permission,
          label: entry.labelAr,
          note: [module, ...(entity === '—' ? [] : [entity]), ...(blocker ? [`لا تعمل ما دامت «${blocker}» ممنوعة عنه`] : [])].join(' · '),
          disabled: !!blocker,
          ...(entry.isDangerous ? { mark: 'حساسة' } : {}),
        },
      ];
    }),
  );
  protected readonly emptyText = computed(() => {
    if (this.offered().length) return 'لا صلاحية بهذا الاسم هنا.';
    if (this.limited()) return 'لا صلاحية هنا تستطيع أنت منحها.';
    return this.mode() === 'give' ? 'عنده كل الصلاحيات.' : 'ليست عنده صلاحيات لتمنعها.';
  });
  protected readonly summary = computed(() => {
    const names = this.choices().map((p) => p.entry.labelAr);
    if (!names.length) return 'لم تختر شيئًا بعد';
    return `اخترت ${countAr(names.length, 'صلاحية واحدة', 'صلاحيتين', 'صلاحيات', 'صلاحية')}: ${names.join('، ')}`;
  });

  protected setMode(mode: string): void {
    this.mode.set(mode as Mode);
    this.picked.set([]);
    this.tried.set(false);
    this.refusal.set(null);
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.tried.set(true);
    this.refusal.set(null);
    const reason = this.reason().trim();
    const dated = this.end() === 'date';
    this.reasonError.set(reason ? null : 'اكتب السبب.');
    this.lastDayError.set(dated && !this.lastDay() ? 'اكتب آخر يوم: اليوم أو بعده.' : null);
    if (!this.chosen().length || this.reasonError() || this.lastDayError()) {
      this.showRefusal();
      return;
    }

    const expiresAt = dated ? cairoEndOfDayInstant(this.lastDay()) : null;
    const state = this.mode() === 'give' ? 'Granted' : 'Denied';
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.batch(this.employeeId(), reason, this.chosen().map((permission) => ({ permission, state, expiresAt }))));
      this.saved.emit();
    } catch (e: unknown) {
      this.refusal.set(e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.');
      this.showRefusal();
    } finally {
      this.busy.set(false);
    }
  }

  /** Save is pressed from anywhere in the list: the first thing that is wrong comes into sight, whole with its field. */
  private showRefusal(): void {
    if (this.destroyRef.destroyed) return; // the window went with its person while the save ran
    afterNextRender(
      () => {
        const wrong = this.host.querySelector('[role="alert"], [data-field-error]');
        (wrong?.closest('ams-field') ?? wrong)?.scrollIntoView?.({ block: 'nearest' });
      },
      { injector: this.injector },
    );
  }
}
