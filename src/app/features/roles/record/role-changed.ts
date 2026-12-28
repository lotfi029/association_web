import { Component, computed, input } from '@angular/core';
import type { PermissionDifference } from '../permission-sets';
import { permissionsAr } from '../role-words';

/** How a changed default role («معدّل») differs from its definition, the same at the side and on its page (association_docs#185). */
@Component({
  selector: 'app-role-changed',
  template: `<p role="note" data-testid="role-changed">لا يطابق تعريفه الافتراضي: {{ how() }}.</p>`,
  styles: `
    p {
      margin: 0;
      padding: var(--s3) var(--s4);
      border: 1px solid var(--warning-bd);
      border-radius: var(--r-input);
      background: var(--warning-bg);
      color: var(--warning);
    }
  `,
})
export class RoleChanged {
  /** From the definition to the role as it is. */
  readonly change = input.required<PermissionDifference>();
  protected readonly how = computed(() => {
    const { added, removed } = this.change();
    return [added.length ? `زادت ${permissionsAr(added.length)}` : '', removed.length ? `نقصت ${permissionsAr(removed.length)}` : ''].filter(Boolean).join('، ');
  });
}
