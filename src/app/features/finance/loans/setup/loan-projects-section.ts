import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { openOnNewParam } from '@core/router/new-param';
import { LoanSetupApiService } from '@data/finance/loan-setup-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import type { LoanProjectItem } from '@data/finance/models/loan-setup.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { ToastBus } from '@util/toast-bus';
import { loanErrorMessage } from '../shared/loan-errors';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'المشروع', stackRole: 'main' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

/**
 * «المشروعات» of «إعدادات الحسابات» (`/finance/settings?tab=projects`): what a loan pays for. Reads `Finance.Loans.View`; adding
 * (also `?new=1`, from «ابدأ هنا»), renaming and stopping need `Finance.Loans.Setup`.
 */
@Component({
  selector: 'app-loan-projects-section',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPill, AmsQuickCreate, AmsTable],
  styleUrls: ['../../shared/finance.scss', './setup-section.scss'],
  template: `
    <ams-card [flush]="true" heading="المشروعات" subheading="النشاط الذي يموّله القرض." data-setup="projects">
      @if (canSetup()) {
        <div amsCardActions class="create">
          <ams-button variant="primary" data-testid="project-new" (click)="openForm(null)">مشروع جديد</ams-button>
        </div>
      }
      @if (error(); as e) {
        <p class="inline-error list-error" role="alert" data-testid="setup-error">{{ e }}</p>
      }
      @if (store.loaded() || all().length) {
        <div class="find">
          <ams-field label="بحث" placeholder="ابحث باسم المشروع" [value]="search()" (valueChange)="search.set($event ?? '')" />
        </div>
        @if (rows().length) {
          <div class="rows">
            <ams-table
              label="المشروعات"
              [stack]="true"
              [customizable]="false"
              [columns]="columns()"
              [rows]="rows()"
              [rowId]="rowId"
              [cellText]="cellText"
              [interactiveRows]="canSetup()"
              (rowClicked)="openForm($event)"
            >
              <ng-template amsCellTemplate="name" let-row><strong>{{ row.nameAr }}</strong></ng-template>
              <ng-template amsCellTemplate="status" let-row>
                <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ cellText(row, 'status') }}</ams-pill>
              </ng-template>
              <ng-template amsCellTemplate="actions" let-row>
                <ams-button variant="ghost" size="sm" (click)="openForm(row)">تعديل</ams-button>
                <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="toggle(row)">{{ row.isActive ? 'إيقاف' : 'تفعيل' }}</ams-button>
              </ng-template>
            </ams-table>
          </div>
        } @else {
          <ams-empty [message]="all().length ? 'لا نتائج للبحث.' : 'لا مشروعات بعد.'" />
        }
      } @else if (failed()) {
        <ams-load-error message="تعذّر تحميل المشروعات." (retried)="load()" />
      } @else {
        <ams-loading />
      }
    </ams-card>

    <ams-quick-create
      [title]="editing() ? 'تعديل المشروع' : 'مشروع جديد'"
      saveLabel="حفظ المشروع"
      formKey="loan-project"
      testId="project-form"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="busy()"
      [dirty]="typed()"
      (saved)="save()"
    >
      <ams-field label="اسم المشروع" [value]="name()" (valueChange)="name.set($event ?? '')" />
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
    <ams-leave-confirm />
  `,
})
export class LoanProjectsSection implements AsksBeforeLeaving {
  private readonly api = inject(LoanSetupApiService);
  protected readonly store = inject(LoanSetupStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canSetup = computed(() => this.permissions.has(FinancePermissions.Loans.Setup));
  protected readonly columns = computed(() => (this.canSetup() ? [...COLUMNS, ACTIONS] : COLUMNS));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly all = this.store.projects;
  protected readonly search = signal('');
  protected readonly rows = computed(() => {
    const q = this.search().trim();
    return q ? this.all().filter((p) => arabicIncludes(p.nameAr, q)) : this.all();
  });
  protected readonly rowId = (p: LoanProjectItem): string => p.id;
  protected readonly cellText = (p: LoanProjectItem, key: string): string => {
    switch (key) {
      case 'name':
        return p.nameAr;
      case 'status':
        return p.isActive ? 'نشط' : 'موقوف';
      default:
        return '';
    }
  };

  protected readonly failed = signal(false);
  protected load(): void {
    this.failed.set(false);
    this.store.ensureLoaded().catch(() => this.failed.set(true));
  }

  // ─── the window ────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<LoanProjectItem | null>(null);
  protected readonly name = signal('');
  protected readonly typed = computed(() => this.name().trim() !== (this.editing()?.nameAr ?? ''));
  protected readonly formError = signal<string | null>(null);

  protected openForm(project: LoanProjectItem | null): void {
    this.editing.set(project);
    this.name.set(project?.nameAr ?? '');
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const name = this.name().trim();
    if (!name) return this.formError.set('اسم المشروع مطلوب.');
    const project = this.editing();
    const call = (): Promise<unknown> => firstValueFrom<unknown>(project ? this.api.updateProject(project.id, name) : this.api.createProject(name));
    const refused = await this.write(call, project ? 'حُفظ الاسم' : 'أُضيف المشروع');
    this.formError.set(refused);
    if (!refused) this.formOpen.set(false);
  }

  protected async toggle(p: LoanProjectItem): Promise<void> {
    this.error.set(null);
    this.error.set(await this.write(() => firstValueFrom(this.api.setProjectActive(p.id, !p.isActive)), p.isActive ? 'أُوقف' : 'فُعّل'));
  }

  /** One write, then the lists again. Returns why it was refused, or null. */
  private async write(call: () => Promise<unknown>, done: string): Promise<string | null> {
    this.busy.set(true);
    try {
      await call();
    } catch (error: unknown) {
      return loanErrorMessage(error, this.errorDisplay);
    } finally {
      this.busy.set(false);
    }
    this.toast.show(done, 'success');
    this.store.reload().catch(() => this.failed.set(true));
    return null;
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.busy(), changed: this.formOpen() && this.typed() });
  }

  constructor() {
    this.load();
    openOnNewParam(
      () => this.canSetup(),
      () => true,
      () => this.openForm(null),
    );
  }
}
