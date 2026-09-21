import {
  Directive,
  EmbeddedViewRef,
  Injector,
  TemplateRef,
  ViewContainerRef,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { PermissionService } from './permission.service';
import type { Permission } from './permissions';

/**
 * `*amsHasPermission="'HR.Employees.Create'"` — shows/hides a template based on the decoded
 * token, the same UI-convenience-not-security-boundary caveat as `PermissionService` itself.
 * Accepts a single permission or an array (any-of).
 */
@Directive({
  selector: '[amsHasPermission]',
})
export class HasPermissionDirective {
  private readonly templateRef = inject(TemplateRef<unknown>);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly permissionService = inject(PermissionService);
  private readonly injector = inject(Injector);

  readonly amsHasPermission = input.required<Permission | string | readonly (Permission | string)[]>();

  private view: EmbeddedViewRef<unknown> | null = null;

  constructor() {
    const allowed = computed(() => {
      const required = this.amsHasPermission();
      if (Array.isArray(required)) {
        return this.permissionService.hasAny(required as readonly string[]);
      }
      return this.permissionService.has(required as string);
    });

    effect(
      () => {
        const isAllowed = allowed();
        if (isAllowed && !this.view) {
          this.view = this.viewContainer.createEmbeddedView(this.templateRef);
        } else if (!isAllowed && this.view) {
          this.viewContainer.clear();
          this.view = null;
        }
      },
      { injector: this.injector },
    );
  }
}
