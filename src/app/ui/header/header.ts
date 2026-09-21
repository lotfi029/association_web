import { Component, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

/** Ported from the prototype's .header/.crumbs — collapse toggle, breadcrumb, theme switch. */
@Component({
  selector: 'ams-header',
  imports: [AmsButton, AmsIcon],
  template: `
    <header class="ams-header">
      <ams-button variant="ghost" size="sm" [icon]="true" (click)="collapseToggled.emit()" aria-label="طي القائمة">
        <ams-icon name="menu" [size]="18" />
      </ams-button>
      <div class="ams-header__crumbs">
        <span>الموارد البشرية</span>
        <span>/</span>
        <b>{{ crumb() }}</b>
      </div>
      <div class="ams-header__right">
        <ams-button size="sm" variant="ghost" (click)="themeToggled.emit()">{{ themeLabel() }}</ams-button>
        <ng-content />
      </div>
    </header>
  `,
  styleUrl: './header.scss',
  host: { style: 'display: block' },
})
export class AmsHeader {
  readonly crumb = input<string>('');
  readonly themeLabel = input<string>('المظهر');
  readonly collapseToggled = output<void>();
  readonly themeToggled = output<void>();
}
