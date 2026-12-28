import { Component, inject } from '@angular/core';
import { I18nService } from '@core/i18n/i18n.service';
import { AmsEmpty } from '@ui/empty/empty';

@Component({
  selector: 'app-not-authorized-page',
  imports: [AmsEmpty],
  template: `
    <div class="page">
      <ams-empty [message]="t('auth.notAuthorized')" />
    </div>
  `,
  styles: `
    .page {
      height: 100dvh;
      display: grid;
      place-items: safe center;
      overflow: hidden auto;
    }
  `,
})
export class NotAuthorizedPage {
  private readonly i18n = inject(I18nService);
  protected readonly t = (key: string) => this.i18n.t(key);
}
