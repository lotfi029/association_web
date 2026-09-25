import { Component, input, output } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';

/**
 * Ported from the prototype's .header/.crumbs — collapse toggle, breadcrumb, theme switch.
 *
 * M0: `moduleLabel` replaces the hardcoded "الموارد البشرية" — the breadcrumb's first segment is
 * now whichever module is active (Inventory/Suppliers/Beneficiaries/Kitchen too, not just HR).
 * `[amsHeaderScope]`-projected content renders between the breadcrumb and the theme toggle — the
 * shell's own warehouse/kitchen `<select>`s, present only on the routes they apply to.
 */
@Component({
  selector: 'ams-header',
  imports: [AmsButton, AmsIcon],
  template: `
    <header class="ams-header">
      <ams-button variant="ghost" size="sm" [icon]="true" (click)="collapseToggled.emit()" aria-label="طي القائمة">
        <ams-icon name="menu" [size]="18" />
      </ams-button>
      <div class="ams-header__crumbs">
        <span>{{ moduleLabel() }}</span>
        <span>/</span>
        <b>{{ crumb() }}</b>
      </div>
      <div class="ams-header__right">
        <ng-content select="[amsHeaderScope]" />
        <ams-button size="sm" variant="ghost" (click)="themeToggled.emit()">{{ themeLabel() }}</ams-button>
        <ng-content />
      </div>
    </header>
  `,
  styleUrl: './header.scss',
  host: { style: 'display: block' },
})
export class AmsHeader {
  readonly moduleLabel = input<string>('الموارد البشرية');
  readonly crumb = input<string>('');
  readonly themeLabel = input<string>('المظهر');
  readonly collapseToggled = output<void>();
  readonly themeToggled = output<void>();
}
