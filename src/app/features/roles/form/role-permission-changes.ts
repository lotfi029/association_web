import { Component, input } from '@angular/core';
import { AmsPill } from '@ui/pill/pill';
import type { PermissionDifference } from '../permission-sets';

/** What a role loses and what it gains, by name: in the question before its permissions are saved, and before they are restored. */
@Component({
  selector: 'app-role-permission-changes',
  imports: [AmsPill],
  template: `
    @if (changes().removed; as list) {
      @if (list.length > 0) {
        <section class="changed changed--removed">
          <h3>تُزال ({{ list.length }})</h3>
          <ul data-testid="role-save-removed">
            @for (p of list; track p.permission) {
              <li>
                <span>{{ p.labelAr }}</span>
                @if (p.isDangerous) {
                  &ngsp;<ams-pill variant="warning">حساسة</ams-pill>
                }
              </li>
            }
          </ul>
        </section>
      }
    }
    @if (changes().added; as list) {
      @if (list.length > 0) {
        <section class="changed">
          <h3>تُضاف ({{ list.length }})</h3>
          <ul data-testid="role-save-added">
            @for (p of list; track p.permission) {
              <li>
                <span>{{ p.labelAr }}</span>
                @if (p.isDangerous) {
                  &ngsp;<ams-pill variant="warning">حساسة</ams-pill>
                }
              </li>
            }
          </ul>
        </section>
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .changed {
      h3 {
        margin: 0 0 var(--s1);
        color: var(--success);
        font-size: var(--fs-desc);
      }
      ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--s3);
        padding-block: var(--s2);
        border-top: 1px solid var(--border);
      }
    }
    .changed--removed h3 {
      color: var(--danger);
    }
  `,
})
export class RolePermissionChanges {
  readonly changes = input.required<PermissionDifference>();
}
