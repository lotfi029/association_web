import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { AmsButton } from '@ui/button/button';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { ToastBus } from '@util/toast-bus';

type Format = 'pdf' | 'docx';

/** The dossier's ten sections (API `FamilyDossierModel`); 5 «الاحتياجات الطبية» only with Members.Health. */
export const EXPORT_SECTIONS: readonly (readonly [number, string])[] = [
  [1, 'بيانات المستفيد'],
  [2, 'المستفيدون (أفراد الأسرة)'],
  [3, 'الدخل والمصروفات الشهرية'],
  [4, 'الاحتياجات'],
  [5, 'الاحتياجات الطبية'],
  [6, 'وصف السكن'],
  [7, 'رأي الباحث الاجتماعي والمراجع'],
  [8, 'ملخص المساعدات المسجلة'],
  [9, 'المرفقات'],
  [10, 'سجل المستفيد'],
];
const HEALTH_SECTION = 5;

/** The `?sections=` value: absent when every visible section is chosen, else the numbers in order. */
export function sectionsParam(chosen: readonly number[], visible: readonly number[]): string | null {
  const set = [...new Set(chosen)].filter((n) => visible.includes(n)).sort((a, b) => a - b);
  return set.length === visible.length ? null : set.join(',');
}

/**
 * FC W4 (plan §6 «تصدير»): one menu on the family page — the dossier as PDF or Word (`Inventory.Beneficiaries.Export`),
 * «اختيار الأقسام…» (a drawer with the ten sections; «الاحتياجات الطبية» only with Members.Health), the case-study form
 * filled in, and the blank form (`View`). Every file comes from the server (`no-store`, the Arabic file name in
 * `Content-Disposition`); a 429 (the export rate limit) shows the server's sentence.
 */
@Component({
  selector: 'app-family-export',
  imports: [AmsButton, AmsCheckList, AmsDrawer, AmsField, AmsMenuButton],
  template: `
    @if (items().length) {
      <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="family-export" [items]="items()" (selected)="run($event)" />
    }
    <ams-drawer [open]="sectionsOpen()" title="تصدير ملف المستفيد — اختيار الأقسام" (closed)="sectionsOpen.set(false)">
      @if (sectionsOpen()) {
        <div class="export-form" data-testid="export-sections">
          <ams-check-list label="الأقسام" [min]="1" [options]="sectionOptions()" [value]="chosen()" (valueChange)="chosen.set($event)" [showErrors]="tried()" />
          <ams-field label="الصيغة" kind="select" [options]="formatOptions" [value]="format()" (valueChange)="format.set($any($event) ?? 'pdf')" data-testid="export-format" />
          @if (error(); as e) {
            <p class="inline-error" role="alert" data-testid="export-error">{{ e }}</p>
          }
          <div class="form-actions">
            <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="exportChosen()" data-testid="export-run">تصدير</ams-button>
            <ams-button variant="ghost" size="sm" (click)="sectionsOpen.set(false)">إلغاء</ams-button>
          </div>
        </div>
      }
    </ams-drawer>
  `,
  styleUrls: ['../family-shared.scss'],
  styles: `
    :host {
      display: inline-block;
    }
    .export-form {
      display: flex;
      flex-direction: column;
      gap: var(--s4);
    }
  `,
})
export class FamilyExport {
  private readonly http = inject(HttpClient);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  /** The family to export; null = the blank form only (the list page). */
  readonly familyId = input<string | null>(null);

  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Export));
  protected readonly canBlank = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));
  private readonly health = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  private readonly visibleSections = computed(() => EXPORT_SECTIONS.map(([n]) => n).filter((n) => n !== HEALTH_SECTION || this.health()));

  protected readonly items = computed<readonly MenuItem[]>(() => {
    const out: MenuItem[] = [];
    const item = (id: string, label: string, detail?: string): MenuItem => ({ id, label, detail, path: null, query: null });
    if (this.familyId() && this.canExport()) {
      out.push(
        item('dossier-pdf', 'ملف المستفيد — بي دي إف', 'كل الأقسام'),
        item('dossier-docx', 'ملف المستفيد — وورد', 'كل الأقسام'),
        item('sections', 'اختيار الأقسام…', 'ملف المستفيد بأقسام تختارها'),
        item('form-pdf', 'استمارة بحث الحالة — بي دي إف', 'معبأة ببيانات المستفيد'),
        item('form-docx', 'استمارة بحث الحالة — وورد', 'معبأة ببيانات المستفيد'),
      );
    }
    if (this.canBlank()) out.push(item('blank-pdf', 'استمارة فارغة — بي دي إف'), item('blank-docx', 'استمارة فارغة — وورد'));
    return out;
  });

  protected readonly formatOptions: readonly FieldOption[] = [
    { value: 'pdf', label: 'بي دي إف' },
    { value: 'docx', label: 'وورد' },
  ];
  protected readonly sectionOptions = computed<readonly CheckListOption[]>(() =>
    EXPORT_SECTIONS.filter(([n]) => this.visibleSections().includes(n)).map(([n, label]) => ({ value: String(n), label: `${n}. ${label}` })),
  );
  protected readonly sectionsOpen = signal(false);
  protected readonly chosen = signal<readonly string[]>([]);
  protected readonly format = signal<Format>('pdf');
  protected readonly tried = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected run(id: string): void {
    // FC-FIX-1: one file at a time - repeated clicks would only burn the export rate limit (20 a minute).
    if (this.busy()) {
      this.toast.show('جارٍ إعداد الملف السابق…', 'info');
      return;
    }
    switch (id) {
      case 'sections':
        this.chosen.set(this.visibleSections().map(String));
        this.format.set('pdf');
        this.tried.set(false);
        this.error.set(null);
        this.sectionsOpen.set(true);
        return;
      case 'blank-pdf':
      case 'blank-docx':
        void this.download('/api/families/export/blank-form', { format: id === 'blank-pdf' ? 'pdf' : 'docx' }, 'استمارة-بحث-حالة-فارغة');
        return;
      default: {
        const [template, format] = id.split('-') as ['dossier' | 'form', Format];
        void this.download(`/api/families/${this.familyId()}/export`, { format, template }, template === 'dossier' ? 'ملف-مستفيد' : 'استمارة-بحث-حالة');
      }
    }
  }

  protected async exportChosen(): Promise<void> {
    this.tried.set(true);
    const chosen = this.chosen().map(Number);
    if (!chosen.length) {
      this.error.set('اختر قسمًا واحدًا على الأقل.');
      return;
    }
    const sections = sectionsParam(chosen, this.visibleSections());
    const params: Record<string, string> = { format: this.format(), template: 'dossier' };
    if (sections) params['sections'] = sections;
    if (await this.download(`/api/families/${this.familyId()}/export`, params, 'ملف-مستفيد')) this.sectionsOpen.set(false);
  }

  private async download(url: string, params: Record<string, string>, fallback: string): Promise<boolean> {
    this.busy.set(true);
    this.error.set(null);
    this.toast.show('جارٍ إعداد الملف…', 'info');
    try {
      await downloadFile(this.http, url, { params: new HttpParams({ fromObject: params }), fallbackName: `${fallback}.${params['format']}` });
      return true;
    } catch (error: unknown) {
      const readable = await withParsedBlobError(error);
      const msg = readable instanceof HttpErrorResponse ? this.errorDisplay.messageFor(readable) : 'تعذّر التصدير.';
      if (this.sectionsOpen()) this.error.set(msg);
      else this.toast.show(msg, 'danger');
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}
