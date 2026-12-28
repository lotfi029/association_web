import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, Injector, input, linkedSignal, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeMade, noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { AmsField, type FieldOption } from '@ui/field/field';
import { roleLabel } from '@util/enum-labels';
import type { RoleDetail, RoleSummary } from '../models/role.model';
import { RoleApiService } from '../services/role-api.service';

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
/** The Admin's role is no start for another one. */
const ADMIN_ROLE = 'Admin';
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
    <ams-field label="الوصف" hint="سطر واحد يقول ما يفعله صاحب الدور" [disabled]="busy()" [value]="form().description" (valueChange)="set('description', $event)" />
    @if (role(); as r) {
      <p class="role-form__note">رمز الدور <bdi dir="ltr">{{ r.name }}</bdi> لا يتغير.</p>
    } @else {
      <ams-field label="رمز الدور" hint="حروف إنجليزية، ولا يتغير بعد الحفظ" [ltr]="true" [error]="errors().code ?? null" [disabled]="busy()" [value]="form().code" (valueChange)="set('code', $event)" />
      @if (canCopy) {
        <ams-field label="الصلاحيات" kind="select" [options]="starts()" [disabled]="busy()" [value]="form().copy" (valueChange)="set('copy', $any($event) ?? '')" />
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** The role to edit; without one it is a new role. */
  readonly role = input<RoleDetail | null>(null);
  /** The roles a new one can be a copy of. */
  readonly roles = input<readonly RoleSummary[]>([]);
  readonly saved = output<void>();
  readonly created = output<NewRole>();
  /** No answer came, so the role may be there already: the list is to be read again. */
  readonly unsure = output<void>();

  /** Without `AssignPermissions` the API refuses a permission the person lacks, so a copy could not be promised. */
  protected readonly canCopy = [IdentityPermissions.Roles.Update, IdentityPermissions.Roles.AssignPermissions].every((p) => inject(PermissionService).has(p));
  protected readonly starts = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'ابدأ بلا صلاحيات' },
    ...this.roles()
      .filter((r) => r.name !== ADMIN_ROLE)
      .map((r) => ({ value: r.id, label: `نسخة من ${roleLabel(r.name, r.nameAr)}` })),
  ]);

  private readonly start = computed<RoleFields>(() => {
    const r = this.role();
    return { nameAr: r?.nameAr ?? '', description: r?.description ?? '', code: r?.name ?? '', copy: '' };
  });
  protected readonly form = linkedSignal(() => this.start());
  /** Something was changed, so the window asks before it drops it. */
  readonly dirty = computed(() => (Object.keys(this.start()) as (keyof RoleFields)[]).some((k) => this.form()[k] !== this.start()[k]));
  readonly busy = signal(false);
  /** What is wrong with a field, beside it until it is edited. */
  protected readonly errors = signal<FieldErrors>({});
  protected readonly refusal = signal<string | null>(null);
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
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
      if (role) {
        await firstValueFrom(this.api.update(role.id, { name: role.name, ...words }));
        if (!this.gone) this.saved.emit();
        return;
      }
      const made = await this.create({ name: f.code.trim(), ...words }, f.copy);
      if (made && !this.gone) this.created.emit(made);
    } catch (error: unknown) {
      this.refusal.set(this.reason(error));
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

  /** Null when no answer came: the window then says so and stays. */
  private async create(body: { name: string; nameAr: string; description: string | null }, copy: string): Promise<NewRole | null> {
    // Read first: a role that can't be read makes no new one.
    const source = copy ? await firstValueFrom(this.api.get(copy)) : null;
    let id: string;
    try {
      ({ id } = await firstValueFrom(this.api.create(body)));
    } catch (error: unknown) {
      if (!noAnswer(error)) throw error;
      this.refusal.set(mayBeMade('الدور', 'قائمة الأدوار'));
      if (!this.gone) this.unsure.emit();
      return null;
    }
    if (!source) return { id, copy: null };
    const from = roleLabel(source.name, source.nameAr);
    try {
      if (source.permissions.length) await firstValueFrom(this.api.setPermissions(id, source.permissions));
      return { id, copy: { from, reason: null } };
    } catch (error: unknown) {
      return { id, copy: { from, reason: this.reason(error) } };
    }
  }

  private reason(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.';
  }

  /** Shows what is wrong, and gives the first wrong field the focus. */
  private refuse(errors: FieldErrors): void {
    this.errors.set(errors);
    afterNextRender(
      () => this.host.querySelector('[data-field-error]')?.closest('.ams-fgroup')?.querySelector<HTMLElement>('input')?.focus(),
      { injector: this.injector },
    );
  }
}
