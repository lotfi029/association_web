import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, linkedSignal, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { RoleWrites } from '@data/hr/role-writes';
import { AmsField, type FieldOption } from '@ui/field/field';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import type { CreateRoleBody, RoleDetail, RoleSummary } from '../models/role.model';
import { isAdminRole } from '../role-words';
import { RoleApiService } from '../services/role-api.service';
import { type RoleRefusal, roleWriter } from '../services/role-writer';

/** A new role; `reason` says why it did not get the permissions of the role it copies, which is `from`; `stale`: because someone
 * else changed the new role first. */
export interface NewRole {
  readonly id: string;
  readonly copy: { readonly from: string; readonly reason: string | null; readonly stale: boolean } | null;
}

interface RoleFields {
  readonly nameAr: string;
  readonly description: string;
  readonly code: string;
  /** The role to copy; empty starts without permissions. */
  readonly copy: string;
}

type FieldErrors = Partial<Record<keyof RoleFields, string>>;

const CODE = /^[A-Za-z][A-Za-z0-9]*$/;
/** The longest of each, as in the API (`CreateRole.cs`, `UpdateRole.cs`). */
const LONGEST = { nameAr: 100, description: 500, code: 256 } as const;
/** The field that each refusal of the API is about (`RoleErrors.cs`); a validation failure names its own. */
const REFUSED_FIELD: Readonly<Record<string, keyof RoleFields | undefined>> = {
  'Role.DuplicateName': 'code',
  'Role.DuplicateNameAr': 'nameAr',
  'Role.DefaultRoleCodeIsFixed': 'code',
};
const differs = (a: RoleFields, b: RoleFields): boolean => (Object.keys(a) as (keyof RoleFields)[]).some((k) => a[k] !== b[k]);
/** `start` with the fields of `form` that are no longer as they were in `before`. */
const typedOver = (start: RoleFields, form: RoleFields, before: RoleFields): RoleFields => ({
  ...start,
  ...Object.fromEntries((Object.keys(form) as (keyof RoleFields)[]).filter((k) => form[k] !== before[k]).map((k) => [k, form[k]])),
});
const sameName = (a: string, b: string): boolean => a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');

/**
 * The fields of a role (association_docs#186): of a new one («دور جديد»), or the name and the description of one that is there.
 * The window around it owns the buttons and calls `submit()`. A used name or code is refused against the roles as they are at
 * that moment. A copy is made in two calls: the role, then its permissions; when the second fails the role stays, empty.
 */
@Component({
  selector: 'app-role-form',
  imports: [AmsField],
  template: `
    <ams-field label="اسم الدور" [maxChars]="longest.nameAr" [error]="errors().nameAr ?? null" [disabled]="busy()" [value]="form().nameAr" (valueChange)="set('nameAr', $event)" />
    <ams-field label="الوصف" hint="سطر واحد يقول ما يفعله صاحب الدور" [maxChars]="longest.description" [error]="errors().description ?? null" [disabled]="busy()" [value]="form().description" (valueChange)="set('description', $event)" />
    @if (role(); as r) {
      <div class="role-form__code" data-testid="role-code">
        <p class="role-form__note">رمز الدور <bdi dir="ltr">{{ r.name }}</bdi> لا يتغير.</p>
        @if (errors().code; as msg) {
          &ngsp;<p class="role-form__error" role="alert">{{ msg }}</p>
        }
      </div>
    } @else {
      <ams-field label="رمز الدور" hint="حروف إنجليزية، ولا يتغير بعد الحفظ" [ltr]="true" [maxChars]="longest.code" [error]="errors().code ?? null" [disabled]="busy()" [value]="form().code" (valueChange)="set('code', $event)" />
      @if (canCopy) {
        <ams-field label="الصلاحيات" kind="select" [options]="starts()" [disabled]="busy()" [value]="form().copy" (valueChange)="set('copy', $event ?? '')" />
      } @else {
        <p class="role-form__note">يبدأ الدور بلا صلاحيات. نسخ صلاحيات دور آخر يحتاج إلى صلاحيتي تعديل الأدوار وإسناد الصلاحيات.</p>
      }
    }
    @if (refusal(); as msg) {
      <p class="role-form__error" role="alert">{{ msg }}</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s4);
      min-width: 0;
    }
    .role-form__note,
    .role-form__error {
      margin: 0;
    }
    .role-form__code {
      display: grid;
      gap: var(--s2);
    }
    .role-form__note {
      color: var(--text-2);
    }
    .role-form__error {
      color: var(--danger);
    }
    bdi {
      white-space: normal;
      overflow-wrap: anywhere;
    }
  `,
})
export class RoleForm {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly writer = roleWriter();
  private readonly writes = inject(RoleWrites);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** The role to edit; without one it is a new role. */
  readonly role = input<RoleDetail | null>(null);
  /** The roles a new one can be a copy of. */
  readonly roles = input<readonly RoleSummary[]>([]);
  readonly saved = output<void>();
  readonly created = output<NewRole>();

  /** Without `AssignPermissions` the API refuses a permission the person lacks, so a copy could not be promised. */
  protected readonly canCopy = [IdentityPermissions.Roles.Update, IdentityPermissions.Roles.AssignPermissions].every((p) => inject(PermissionService).has(p));
  protected readonly starts = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'ابدأ بلا صلاحيات' },
    ...this.roles()
      .filter((r) => !isAdminRole(r))
      .map((r) => ({ value: r.id, label: `نسخة من ${roleLabel(r.name, r.nameAr)}` })),
  ]);

  private readonly start = computed<RoleFields>(() => {
    const r = this.role();
    return { nameAr: r?.nameAr ?? '', description: r?.description ?? '', code: r?.name ?? '', copy: '' };
  });
  /** Another role starts over. The same one read again brings its new words into each field where nothing was typed. */
  protected readonly form = linkedSignal<{ readonly id: string | null; readonly start: RoleFields }, RoleFields>({
    source: () => ({ id: this.role()?.id ?? null, start: this.start() }),
    computation: ({ id, start }, last) => (last && last.source.id === id ? typedOver(start, last.value, last.source.start) : start),
  });
  /** Something was changed, so the window asks before it drops it. */
  readonly dirty = computed(() => differs(this.form(), this.start()));
  readonly busy = signal(false);
  /** What is wrong with a field, beside it until it is edited. */
  protected readonly errors = signal<FieldErrors>({});
  protected readonly refusal = signal<string | null>(null);
  protected readonly longest = LONGEST;

  constructor() {
    // The first field takes the focus, also from the focus trap of a window that opens with the form.
    afterNextRender(() => {
      const first = this.host.querySelector<HTMLElement>('input');
      first?.setAttribute('cdkFocusInitial', '');
      first?.focus();
    });
  }

  protected set(key: keyof RoleFields, value: string): void {
    this.form.update((f) => ({ ...f, [key]: value }));
    this.errors.update((e) => ({ ...e, [key]: undefined }));
    this.refusal.set(null);
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.refusal.set(null);
    const role = this.role();
    const f = this.form();
    const wrong: FieldErrors = {
      ...(f.nameAr.trim() ? {} : { nameAr: 'اكتب اسم الدور.' }),
      ...(role || CODE.test(f.code.trim()) ? {} : { code: 'رمز الدور حروف إنجليزية وأرقام بلا مسافات.' }),
    };
    if (Object.keys(wrong).length) {
      this.refuse(wrong);
      return;
    }
    this.busy.set(true);
    try {
      const used = await this.used(f, role);
      if (Object.keys(used).length) {
        this.refuse(used);
        return;
      }
      const words = { nameAr: f.nameAr.trim(), description: f.description.trim() || null };
      await (role ? this.edit(role, words) : this.make({ name: f.code.trim(), ...words }, f.copy));
    } catch (error: unknown) {
      this.show(this.writer.refused(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async used(f: RoleFields, role: RoleDetail | null): Promise<FieldErrors> {
    // As in the API: a role keeps the name it has, also one that another role has too.
    if (role?.nameAr?.trim() === f.nameAr.trim()) return {};
    const others = (await firstValueFrom(this.api.list())).filter((r) => r.id !== role?.id);
    const code = f.code.trim().toLowerCase();
    return {
      ...(others.some((r) => sameName(roleLabel(r.name, r.nameAr), f.nameAr)) ? { nameAr: 'يوجد دور بهذا الاسم.' } : {}),
      ...(!role && others.some((r) => r.name.toLowerCase() === code) ? { code: 'رمز الدور مستخدم.' } : {}),
    };
  }

  /** The code goes back as it is: nobody changes it. */
  private async edit(role: RoleDetail, words: Pick<CreateRoleBody, 'nameAr' | 'description'>): Promise<void> {
    const refusal = await this.writer.send(this.api.update(role, { name: role.name, ...words }), { roleId: role.id, named: words }, { done: 'حفظ الدور تم', said: 'حُفظ الدور.' });
    if (refusal) this.show(refusal);
    else if (!this.writer.gone) this.saved.emit();
  }

  private async make(body: CreateRoleBody, copy: string): Promise<void> {
    // Read first: a role that can't be read makes no new one.
    const source = copy ? await firstValueFrom(this.api.get(copy)) : null;
    let id: string;
    let version: string | null;
    try {
      ({ id, version } = await firstValueFrom(this.api.create(body)));
    } catch (error: unknown) {
      if (noAnswer(error)) this.writes.made({ roleId: null });
      this.show(this.writer.refused(error, mayBeMade('الدور', 'قائمة الأدوار')));
      return;
    }
    const made: NewRole = { id, copy: source && (await this.copyTo(id, version, source)) };
    this.writes.made({ roleId: id });
    if (!this.writer.gone) this.created.emit(made);
    else if (made.copy?.reason) this.toast.show(`حُفظ الدور، ولم تُنسخ صلاحيات «${made.copy.from}». ${made.copy.reason}`, 'danger');
    else this.toast.show('حُفظ الدور.', 'success');
  }

  private async copyTo(id: string, version: string | null, source: RoleDetail): Promise<NonNullable<NewRole['copy']>> {
    const from = roleLabel(source.name, source.nameAr);
    try {
      if (source.permissions.length) {
        // Every save names a version. An API that is not released yet answers the create without one: only then is the role read for it.
        const made = version ? { id, version } : await firstValueFrom(this.api.get(id));
        await firstValueFrom(this.api.setPermissions(made, source.permissions));
      }
      return { from, reason: null, stale: false };
    } catch (error: unknown) {
      return { from, reason: error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.', stale: hasCode(error, 'Role.Stale') };
    }
  }

  /** A refusal in the words of the server: beside the field it is about, else under the fields. */
  private show({ error, text }: RoleRefusal): void {
    if (this.writer.gone) return;
    const wrong = this.fieldsOf(error, text);
    if (Object.keys(wrong).length) this.refuse(wrong);
    else this.refusal.set(text);
  }

  private fieldsOf(error: unknown, text: string): FieldErrors {
    if (!(error instanceof HttpErrorResponse)) return {};
    const field = REFUSED_FIELD[this.errorDisplay.problemOf(error)?.title ?? ''];
    if (field) return { [field]: text };
    return Object.fromEntries(
      Object.entries({ nameAr: 'NameAr', description: 'Description', code: 'Name' }).flatMap(([key, path]) => {
        const said = this.errorDisplay.fieldError(error, path);
        return said ? [[key, said]] : [];
      }),
    );
  }

  /** Shows what is wrong, and gives the first wrong field the focus. */
  private refuse(errors: FieldErrors): void {
    // Left while the names were compared.
    if (this.writer.gone) return this.toast.show([...new Set(Object.values(errors))].join(' '), 'danger');
    this.errors.set(errors);
    afterNextRender(
      () => this.host.querySelector('[data-field-error]')?.closest('.ams-fgroup')?.querySelector<HTMLElement>('input')?.focus(),
      { injector: this.injector },
    );
  }
}
