import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, linkedSignal, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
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

/** A new role; `reason` says why it did not get the permissions of the role it copies, which is `from`. */
export interface NewRole {
  readonly id: string;
  readonly copy: { readonly from: string; readonly reason: string | null } | null;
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
/** The refusals of a changed code: the role keeps the one it has. */
const CODE_IS_FIXED = ['Role.DefaultRoleCodeIsFixed', 'Role.SystemRoleCannotBeRenamed'];
const differs = (a: RoleFields, b: RoleFields): boolean => (Object.keys(a) as (keyof RoleFields)[]).some((k) => a[k] !== b[k]);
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
    <ams-field label="اسم الدور" [error]="errors().nameAr ?? null" [disabled]="busy()" [value]="form().nameAr" (valueChange)="set('nameAr', $event)" />
    <ams-field label="الوصف" hint="سطر واحد يقول ما يفعله صاحب الدور" [error]="errors().description ?? null" [disabled]="busy()" [value]="form().description" (valueChange)="set('description', $event)" />
    @if (role(); as r) {
      <div class="role-form__code" data-testid="role-code">
        <p class="role-form__note">رمز الدور <bdi dir="ltr">{{ r.name }}</bdi> لا يتغير.</p>
        @if (errors().code; as msg) {
          &ngsp;<p class="role-form__error" role="alert">{{ msg }}</p>
        }
      </div>
    } @else {
      <ams-field label="رمز الدور" hint="حروف إنجليزية، ولا يتغير بعد الحفظ" [ltr]="true" [error]="errors().code ?? null" [disabled]="busy()" [value]="form().code" (valueChange)="set('code', $event)" />
      @if (canCopy) {
        <ams-field label="الصلاحيات" kind="select" [options]="starts()" [disabled]="busy()" [value]="form().copy" (valueChange)="set('copy', $any($event) ?? '')" />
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
  /** Another role starts over. The same one read again brings its new words only where nothing was typed. */
  protected readonly form = linkedSignal<{ readonly id: string | null; readonly start: RoleFields }, RoleFields>({
    source: () => ({ id: this.role()?.id ?? null, start: this.start() }),
    computation: ({ id, start }, last) => (last && last.source.id === id && differs(last.value, last.source.start) ? last.value : start),
  });
  /** Something was changed, so the window asks before it drops it. */
  readonly dirty = computed(() => differs(this.form(), this.start()));
  readonly busy = signal(false);
  /** What is wrong with a field, beside it until it is edited. */
  protected readonly errors = signal<FieldErrors>({});
  protected readonly refusal = signal<string | null>(null);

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
      await this.show(this.writer.refused(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async used(f: RoleFields, role: RoleDetail | null): Promise<FieldErrors> {
    const others = (await firstValueFrom(this.api.list())).filter((r) => r.id !== role?.id);
    const code = f.code.trim().toLowerCase();
    return {
      ...(others.some((r) => sameName(roleLabel(r.name, r.nameAr), f.nameAr)) ? { nameAr: 'يوجد دور بهذا الاسم.' } : {}),
      ...(!role && others.some((r) => r.name.toLowerCase() === code) ? { code: 'رمز الدور مستخدم.' } : {}),
    };
  }

  /** The code goes back as it is: nobody changes it. */
  private async edit(role: RoleDetail, words: Pick<CreateRoleBody, 'nameAr' | 'description'>): Promise<void> {
    const refusal = await this.writer.send(this.api.update(role.id, { name: role.name, ...words }), { roleId: role.id }, { done: 'حفظ الدور تم', said: 'حُفظ الدور.' });
    if (refusal) await this.show(refusal);
    else if (!this.writer.gone) this.saved.emit();
  }

  private async make(body: CreateRoleBody, copy: string): Promise<void> {
    // Read first: a role that can't be read makes no new one.
    const source = copy ? await firstValueFrom(this.api.get(copy)) : null;
    let id: string;
    try {
      ({ id } = await firstValueFrom(this.api.create(body)));
    } catch (error: unknown) {
      if (noAnswer(error)) this.writes.made({ roleId: null });
      await this.show(this.writer.refused(error, mayBeMade('الدور', 'قائمة الأدوار')));
      return;
    }
    const made: NewRole = { id, copy: source && (await this.copyTo(id, source)) };
    this.writes.made({ roleId: id });
    if (!this.writer.gone) this.created.emit(made);
    else if (made.copy?.reason) this.toast.show(`حُفظ الدور، ولم تُنسخ صلاحيات «${made.copy.from}». ${made.copy.reason}`, 'danger');
    else this.toast.show('حُفظ الدور.', 'success');
  }

  private async copyTo(id: string, source: RoleDetail): Promise<NonNullable<NewRole['copy']>> {
    const from = roleLabel(source.name, source.nameAr);
    try {
      if (source.permissions.length) await firstValueFrom(this.api.setPermissions(id, source.permissions));
      return { from, reason: null };
    } catch (error: unknown) {
      return { from, reason: error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.' };
    }
  }

  /** A refusal in the words of the server: beside the field it is about, else under the fields. */
  private async show({ error, text }: RoleRefusal): Promise<void> {
    if (this.writer.gone) return;
    const wrong = await this.fieldsOf(error, text);
    if (Object.keys(wrong).length) this.refuse(wrong);
    else this.refusal.set(text);
  }

  private async fieldsOf(error: unknown, text: string): Promise<FieldErrors> {
    if (!(error instanceof HttpErrorResponse)) return {};
    const said = Object.entries({ nameAr: 'NameAr', description: 'Description', code: 'Name' }).flatMap(([field, path]) => {
      const msg = this.errorDisplay.fieldError(error, path);
      return msg ? [[field, msg] as const] : [];
    });
    if (said.length) return Object.fromEntries(said);
    const title = this.errorDisplay.problemOf(error)?.title;
    if (title && CODE_IS_FIXED.includes(title)) return { code: text };
    if (!title?.startsWith('Role.Duplicate')) return {};
    // Which of the two names is used is not said. The code of a role that is there was not changed; for a new one the roles
    // tell, and where they show no such code it is the Arabic name, which the server may compare more loosely than this page.
    const role = this.role();
    const used = role ? {} : await this.used(this.form(), role).catch((): FieldErrors => ({}));
    return used.code && !used.nameAr ? { code: text } : { nameAr: text };
  }

  /** Shows what is wrong, and gives the first wrong field the focus. */
  private refuse(errors: FieldErrors): void {
    // Left while the roles were read.
    if (this.writer.gone) return this.toast.show([...new Set(Object.values(errors))].join(' '), 'danger');
    this.errors.set(errors);
    afterNextRender(
      () => this.host.querySelector('[data-field-error]')?.closest('.ams-fgroup')?.querySelector<HTMLElement>('input')?.focus(),
      { injector: this.injector },
    );
  }
}
