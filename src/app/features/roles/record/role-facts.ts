import { Component, computed, input } from '@angular/core';
import type { RoleDetail } from '../models/role.model';
import { membersAr, permissionsAr, roleGroup } from '../role-words';

/** What is known of a role in four lines, the same at the side and on its page. */
@Component({
  selector: 'app-role-facts',
  template: `
    <dl class="facts">
      <div><dt>المجال</dt><dd>{{ area() }}</dd></div>
      <div><dt>رمز الدور</dt><dd><bdi dir="ltr">{{ role().name }}</bdi></dd></div>
      <div><dt>الصلاحيات</dt><dd>{{ permissions() }}</dd></div>
      <div><dt>الأعضاء</dt><dd>{{ members() }}</dd></div>
    </dl>
  `,
  styleUrl: './role-parts.scss',
})
export class RoleFacts {
  readonly role = input.required<RoleDetail>();
  /** Null while the members load, or when they did not. */
  readonly memberCount = input.required<number | null>();

  protected readonly area = computed(() => roleGroup(this.role()).label);
  protected readonly permissions = computed(() => permissionsAr(this.role().effectivePermissions.length));
  protected readonly members = computed(() => {
    const n = this.memberCount();
    return n === null ? '—' : membersAr(n);
  });
}
