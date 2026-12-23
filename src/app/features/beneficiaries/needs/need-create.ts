import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode, NeedCreated, NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsField } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { enumOptions } from '@util/enum-labels';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { draftErrors, copyDraftOf, draftOf, EMPTY_NEED_DRAFT, inputOf, NeedFields, type NeedDraft } from './need-fields';
import { canEditAll } from './need-rules';

/**
 * NWF (05 `need-create`): «إضافة احتياج» and «تعديل» in `ui/quick-create`, shown in the side window (D19). The family is
 * fixed by the caller. Required first (the shared `app-need-fields`), «المزيد من التفاصيل»: الأولوية, مطلوب قبل, الوصف,
 * ملاحظات. An edit of a Draft changes every field (not the type); a final need, or one waiting on its Draft document
 * (D24), changes its notes only (04 PUT). The server's Arabic `detail` is shown as is.
 */
@Component({
  selector: 'app-need-create',
  imports: [AmsField, AmsQuickCreate, NeedFields],
  template: `
    <ams-quick-create
      placement="side"
      formKey="need"
      [open]="open()"
      (openChange)="$event || close()"
      [(detailed)]="detailed"
      [title]="editing() ? 'تعديل الاحتياج ' + editing()!.number : 'إضافة احتياج'"
      [subtitle]="familyNameAr()"
      [showMore]="!notesOnly()"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="need-create"
      (saved)="save()"
    >
      @if (notesOnly()) {
        <div class="need-details">
          <p class="muted" data-testid="need-notes-only">الاحتياج {{ editing()!.statusAr }}: تُعدَّل الملاحظات فقط.</p>
          <ams-field label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="patch({ notes: $event ?? '' })" data-testid="need-notes" />
        </div>
      } @else {
        <ng-content select="[needFamily]" />
        <app-need-fields
          #fields
          [(draft)]="draft"
          [people]="people()"
          [tree]="tree()"
          [errors]="shownErrors()"
          [typeLocked]="!!editing()"
          [amountUnreadable]="!!editing() && editing()!.amount === null"
          [knownItemName]="known()?.itemNameAr ?? null"
          [knownUnitName]="known()?.unitNameAr ?? null"
          [knownLendable]="known() ? known()!.kind === 'Lending' : null"
        />
      }
      @if (!notesOnly()) {
        <div qcDetails class="need-details">
          <ams-field label="الأولوية" kind="select" [options]="priorityOptions" [value]="draft().priority" (valueChange)="patch({ priority: $event ?? 'Normal' })" data-testid="need-priority" />
          <ams-field label="مطلوب قبل" kind="date" [optional]="true" [value]="draft().neededBy" (valueChange)="patch({ neededBy: $event ?? '' })" data-testid="need-needed-by" />
          <ams-field label="الوصف" [optional]="true" [value]="draft().description" (valueChange)="patch({ description: $event ?? '' })" data-testid="need-description" />
          <ams-field label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="patch({ notes: $event ?? '' })" data-testid="need-notes" />
        </div>
      }
      @if (error(); as e) {
        <p class="inline-error" role="alert" data-testid="need-create-error">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .need-details {
      display: grid;
      gap: var(--s3);
    }
  `,
})
export class NeedCreate {
  private readonly api = inject(NeedsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly familyId = input.required<string>();
  readonly familyNameAr = input<string | null>(null);
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly tree = input<readonly NeedCategoryNode[]>([]);
  /** null = a new need; else the need being edited. */
  readonly editing = input<NeedDto | null>(null);
  /** A new need starting from this one's data (a reversed need stays closed). */
  readonly copyOf = input<NeedDto | null>(null);
  /** A new need for this person ('' = the family). */
  readonly presetPersonId = input('');
  readonly saved = output<NeedCreated | null>();
  readonly closed = output<void>();

  private readonly fields = viewChild<NeedFields>('fields');
  protected readonly priorityOptions = enumOptions('needPriority');
  protected readonly detailed = signal(false);
  protected readonly draft = signal<NeedDraft>(EMPTY_NEED_DRAFT);
  private initial: NeedDraft = EMPTY_NEED_DRAFT;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly tried = signal(false);

  /** The need the form was filled from: its item may be one the user can't look up. */
  protected readonly known = computed(() => this.editing() ?? this.copyOf());
  protected readonly notesOnly = computed(() => {
    const n = this.editing();
    return n !== null && !canEditAll(n);
  });
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.initial));
  private readonly errors = computed(() =>
    this.notesOnly()
      ? {}
      : draftErrors(this.draft(), { amountHidden: !this.permissions.has(FinancePermissions.Transactions.View) && !!this.editing() && this.editing()!.amount === null }),
  );
  protected readonly shownErrors = computed(() => (this.tried() ? this.errors() : {}));

  /** Each opening starts from the need (an edit) or an empty form for the preset person. */
  private readonly reset = effect(() => {
    if (!this.open()) return;
    const n = this.editing();
    const preset = this.presetPersonId();
    const copy = this.copyOf();
    untracked(() => {
      this.initial = n ? draftOf(n) : copy ? copyDraftOf(copy, todayCairo()) : { ...EMPTY_NEED_DRAFT, beneficiaryId: preset };
      this.draft.set(this.initial);
      this.detailed.set(false);
      this.tried.set(false);
      this.error.set(null);
    });
  });

  protected patch(p: Partial<NeedDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  /** The family changed under a new need: its person belongs to the former one. */
  clearPerson(): void {
    this.patch({ beneficiaryId: '' });
  }

  protected close(): void {
    this.open.set(false);
    this.closed.emit();
  }

  protected async save(): Promise<void> {
    this.tried.set(true);
    if (!this.familyId()) {
      this.error.set('اختر الأسرة.');
      return;
    }
    if (Object.keys(this.errors()).length) {
      this.error.set('أكمل الحقول المطلوبة.');
      return;
    }
    const n = this.editing();
    const lendable = this.fields()?.lendable() ?? this.known()?.kind === 'Lending';
    const body = n && this.notesOnly() ? { ...inputOf(draftOf(n), n.kind === 'Lending'), notes: this.draft().notes.trim() || null } : inputOf(this.draft(), lendable);
    this.busy.set(true);
    this.error.set(null);
    try {
      if (n) {
        await firstValueFrom(this.api.edit(n.id, body));
        this.toast.show(`تم حفظ الاحتياج ${n.number}.`, 'success');
        this.open.set(false);
        this.saved.emit(null);
      } else {
        const created = await firstValueFrom(this.api.create(this.familyId(), body));
        this.toast.show(`تم تسجيل الاحتياج ${created.number}.`, 'success');
        this.open.set(false);
        this.saved.emit(created);
      }
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
