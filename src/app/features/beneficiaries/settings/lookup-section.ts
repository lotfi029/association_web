import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { type Observable, firstValueFrom, map, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import type { CaseLookupItem } from '@data/beneficiaries/models/case-data.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsPill, PRIORITY_TONE_OPTIONS, priorityVariant } from '@ui/pill/pill';
import { arabicIncludes } from '@util/arabic-normalize';
import { ToastBus } from '@util/toast-bus';
import { categoryOptions } from '../case-data/expense-plan';
import type { SettingsSection } from './settings-sections';
import { safeRxResource } from '@util/safe-resource';

/** One row of any lookup, normalised (a governorate's code, a priority's rank and colour, a centre's parent). */
interface Row {
  readonly id: string;
  readonly nameAr: string;
  readonly isActive: boolean;
  readonly code?: string | null;
  readonly rank?: number;
  readonly colorToken?: string;
  readonly parentId?: string | null;
  readonly sortOrder?: number;
  readonly needCategoryId?: string | null;
}

interface Draft {
  nameAr: string;
  code: string;
  rank: number | null;
  colorToken: string;
  needCategoryId: string;
}

const EMPTY: Draft = { nameAr: '', code: '', rank: null, colorToken: 'warning', needCategoryId: '' };

/**
 * RD2 (redesign v2, A4/A6, plan §3.1): one lookup section of «إعدادات المستفيدين والكفلاء» - search, a parent filter
 * where relevant (centres by governorate, villages by centre), a table (الاسم · الحالة مفعّل/معطّل · an extra column),
 * create and «تعديل» (or a press on the row) in the side window, «تعطيل / تفعيل». NEVER a delete. Each section saves through the SAME
 * API as the old Settings → الأسر cards (`/api/<lookup>`), under `Beneficiaries.Settings.Manage`. «مستخدم في» is not
 * shown: no lookup read returns a usage count (S5, an open question).
 */
@Component({
  selector: 'app-lookup-section',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsQuickCreate, AmsEmpty, AmsField, AmsLoadError, AmsLoading, AmsPill, AmsTable],
  templateUrl: './lookup-section.html',
  styleUrl: './lookup-section.scss',
})
export class LookupSection {
  private readonly caseApi = inject(CaseDataApiService);
  private readonly familyApi = inject(FamilyLookupsApiService);
  private readonly benApi = inject(BeneficiaryLookupsApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly section = input.required<SettingsSection>();

  protected readonly toneOptions: readonly FieldOption[] = PRIORITY_TONE_OPTIONS.map((o) => ({ value: o.value, label: o.label }));
  protected readonly priorityVariant = priorityVariant;
  protected readonly canUpdate = computed(() => this.permissions.has(BeneficiariesPermissions.Settings.Manage));
  protected readonly isPriority = computed(() => this.section().source.kind === 'priority');
  protected readonly hasCode = computed(() => this.caseKind() === 'governorates');
  protected readonly caseKind = computed(() => {
    const s = this.section().source;
    return s.kind === 'case' ? s.lookup : null;
  });
  protected readonly parentKind = computed(() => (this.caseKind() === 'centers' ? 'governorates' : this.caseKind() === 'villages' ? 'centers' : null));
  protected readonly parentLabel = computed(() => (this.caseKind() === 'centers' ? 'المحافظة' : 'المركز'));
  protected readonly extraLabel = computed(() => (this.hasCode() ? 'كود الرقم القومي' : this.hasCategory() ? 'تصنيف الاحتياج المعتاد' : this.isPriority() ? 'الترتيب واللون' : this.parentKind() ? this.parentLabel() : null));

  /** An expense type suggests the need category it usually becomes (association_docs #19). */
  protected readonly hasCategory = computed(() => this.caseKind() === 'expense-types');
  private readonly tree = safeRxResource({ params: () => (this.hasCategory() ? true : undefined), stream: () => this.needsApi.tree() });
  private readonly categoryPaths = computed(() => new Map(categoryOptions(this.tree.hasValue() ? this.tree.value() : []).map((o) => [o.id, o.path])));
  protected readonly categoryChoices = computed<readonly FieldOption[]>(() => {
    const out = [...this.categoryPaths()].map(([value, label]) => ({ value, label }));
    const current = this.draft().needCategoryId;
    // One that is no longer offered stays shown, so saving another field does not lose it.
    if (current && !this.categoryPaths().has(current)) out.unshift({ value: current, label: 'التصنيف الحالي (غير مفعّل)' });
    return out;
  });

  protected readonly search = signal('');
  protected readonly parentId = signal('');

  private readonly parents = safeRxResource({
    params: () => this.parentKind(),
    stream: ({ params }) => (params ? this.caseApi.adminList(params) : of([] as readonly CaseLookupItem[])),
  });
  protected readonly parentOptions = computed<readonly FieldOption[]>(() =>
    (this.parents.value() ?? []).map((p) => ({ value: p.id, label: p.isActive ? p.nameAr : `${p.nameAr} (معطّل)` })),
  );
  private readonly parentNames = computed(() => new Map((this.parents.value() ?? []).map((p) => [p.id, p.nameAr])));

  protected readonly list = safeRxResource({
    params: () => ({ section: this.section(), parent: this.parentId() || null }),
    stream: ({ params }) => this.load(params.section, params.parent),
  });
  protected readonly rows = computed(() => {
    const q = this.search().trim();
    const all = this.list.value() ?? [];
    return q ? all.filter((r) => arabicIncludes(r.nameAr, q) || (r.code ?? '').includes(q)) : all;
  });
  /** «—» until the list is read: a count that is not known is never 0. */
  protected readonly countText = computed(() => {
    const all = this.list.value();
    return all ? `${all.length} قيمة` : '—';
  });

  private load(section: SettingsSection, parent: string | null): Observable<readonly Row[]> {
    const s = section.source;
    switch (s.kind) {
      case 'case':
        return this.caseApi.adminList(s.lookup, parent);
      case 'family':
        return this.familyApi.list(s.lookup);
      case 'social':
        return this.benApi.socialStatuses(true);
      case 'caseType':
        return this.benApi.caseTypes(true);
      case 'priority':
        return this.benApi.priorities(true).pipe(map((rows) => [...rows].sort((a, b) => a.rank - b.rank)));
      default:
        return of([]);
    }
  }

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'name', label: 'الاسم', stackRole: 'main' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    ...(this.extraLabel() ? [{ key: 'extra', label: this.extraLabel() ?? '' } as TableColumn] : []),
    ...(this.canUpdate() ? [{ key: 'actions', label: 'إجراءات', stackRole: 'action' } as TableColumn] : []),
  ]);
  protected readonly rowId = (r: Row): string => r.id;
  protected readonly cellText = (r: Row, key: string): string => (key === 'name' ? r.nameAr : key === 'extra' ? this.extra(r) : '');
  protected readonly parentName = computed(() => (this.parentId() ? (this.parentNames().get(this.parentId()) ?? null) : null));

  protected extra(r: Row): string {
    if (this.hasCode()) return r.code ?? '—';
    if (this.hasCategory()) return r.needCategoryId ? (this.categoryPaths().get(r.needCategoryId) ?? 'غير مفعّل') : '—';
    if (this.parentKind()) return (r.parentId && this.parentNames().get(r.parentId)) || '—';
    return '';
  }

  // ─── the window ──────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly dialogOpen = signal(false);
  protected readonly editing = signal<Row | null>(null);
  protected readonly draft = signal<Draft>(EMPTY);
  protected readonly dirty = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly nameError = signal<string | null>(null);
  protected readonly dialogTitle = computed(() => (this.editing() ? `تعديل ${this.section().item}` : this.section().create));

  protected openAdd(): void {
    this.editing.set(null);
    const rank = Math.max(0, ...(this.list.value() ?? []).map((r) => r.rank ?? 0)) + 1;
    this.draft.set({ ...EMPTY, rank: this.isPriority() ? rank : null });
    this.openDialog();
  }

  protected openEdit(r: Row): void {
    this.editing.set(r);
    this.draft.set(this.valuesOf(r));
    this.openDialog();
  }

  private valuesOf(r: Row): Draft {
    return { nameAr: r.nameAr, code: r.code ?? '', rank: r.rank ?? null, colorToken: r.colorToken ?? 'warning', needCategoryId: r.needCategoryId ?? '' };
  }

  private openDialog(): void {
    this.error.set(null);
    this.nameError.set(null);
    this.dirty.set(false);
    this.dialogOpen.set(true);
  }

  protected patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.dirty.set(true);
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    const name = d.nameAr.trim();
    this.nameError.set(name ? null : 'الاسم بالعربية مطلوب.');
    if (!name) return;
    if (this.hasCode() && d.code.trim() && !/^\d{2}$/.test(d.code.trim())) {
      this.error.set('كود المحافظة رقمان.');
      return;
    }
    if (this.isPriority() && (d.rank === null || !Number.isInteger(d.rank) || d.rank < 1 || d.rank > 1000)) {
      this.error.set('الترتيب رقم صحيح من 1 إلى 1000.');
      return;
    }
    if (this.parentKind() && !this.editing() && !this.parentId()) {
      this.error.set(`اختر ${this.parentLabel()} أولًا.`);
      return;
    }
    const row = this.editing();
    await this.run(async () => {
      await firstValueFrom(row ? this.update(row, { ...d, nameAr: name }, row.isActive) : this.create(name));
      this.dialogOpen.set(false);
      this.toast.show(row ? 'تم الحفظ.' : 'تمت الإضافة.', 'success');
    });
  }

  /** Saves the row's own values, never the window's draft (it may hold a discarded edit of this row). */
  protected async toggle(r: Row): Promise<void> {
    await this.run(() => firstValueFrom(this.update(r, this.valuesOf(r), !r.isActive)));
  }

  private create(name: string): Observable<unknown> {
    const s = this.section().source;
    const d = this.draft();
    switch (s.kind) {
      case 'case':
        return this.caseApi.create(s.lookup, { nameAr: name, parentId: this.parentId() || null, code: d.code.trim() || null, needCategoryId: d.needCategoryId || null });
      case 'family':
        return this.familyApi.create(s.lookup, { nameAr: name });
      case 'social':
        return this.benApi.createSocialStatus({ nameAr: name });
      case 'caseType':
        return this.benApi.createCaseType({ nameAr: name });
      case 'priority':
        return this.benApi.createPriority({ nameAr: name, rank: d.rank ?? 1, colorToken: d.colorToken });
      default:
        return of(null);
    }
  }

  private update(r: Row, values: Draft, isActive: boolean): Observable<unknown> {
    const s = this.section().source;
    const { nameAr } = values;
    switch (s.kind) {
      case 'case':
        return this.caseApi.update(s.lookup, r.id, { nameAr, sortOrder: r.sortOrder ?? null, code: values.code.trim() || null, needCategoryId: values.needCategoryId || null, isActive });
      case 'family':
        return this.familyApi.update(s.lookup, r.id, { nameAr, isActive });
      case 'social':
        return this.benApi.updateSocialStatus(r.id, { nameAr, isActive });
      case 'caseType':
        return this.benApi.updateCaseType(r.id, { nameAr, isActive });
      case 'priority':
        return this.benApi.updatePriority(r.id, { nameAr, rank: values.rank ?? r.rank ?? 1, colorToken: values.colorToken, isActive });
      default:
        return of(null);
    }
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.list.reload();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
