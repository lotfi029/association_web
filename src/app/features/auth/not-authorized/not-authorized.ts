import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { I18nService } from '@core/i18n/i18n.service';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';

@Component({
  selector: 'app-not-authorized-page',
  imports: [AmsButton, AmsEmpty],
  template: `
    <div class="page">
      <ams-empty [message]="t('auth.notAuthorized')">
        <p class="back"><ams-button (click)="goHome()">العودة إلى الرئيسية</ams-button></p>
      </ams-empty>
    </div>
  `,
  styles: `
    .page {
      height: 100dvh;
      display: grid;
      place-items: safe center;
      overflow: hidden auto;
    }
    .back { margin: var(--s4) 0 0; }
  `,
})
export class NotAuthorizedPage {
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  protected readonly t = (key: string) => this.i18n.t(key);

  /** The page has no menu, and the app on a home screen no button of a browser. */
  protected goHome(): void {
    void this.router.navigateByUrl('/home');
  }
}
