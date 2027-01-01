import { Component, ViewContainerRef, effect, inject, untracked } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TokenStore } from '@core/auth/token-store';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PushClick } from '@core/notifications/push-click';
import { fileToSave, type WaitingFile } from '@util/file-to-save';
import { sideWindowHost } from './window-host';

const SESSION_CHANGED_TEXT = 'تم تسجيل الخروج أو تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة';

const OUTSIDE_THE_SHELL = /^\/(not-authorized|design-system)(?![\w-])/;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
})
export class App {
  private readonly container = inject(ViewContainerRef);
  private readonly errors = inject(ErrorDisplayService);
  private readonly overAll = sideWindowHost();
  private noticeShown = false;

  constructor() {
    // The shell opens what a pressed push leads to. A signed-in person may be on a page outside it, and goes to «الرئيسية» first.
    const [pushClick, router] = [inject(PushClick), inject(Router)];
    effect(() => {
      if (pushClick.waiting() && OUTSIDE_THE_SHELL.test(untracked(() => router.url))) void router.navigateByUrl('/home');
    });
    // CW-4 / C-2: when another tab signs out or switches user, the blocking notice is mounted here, at the root — so it
    // works on every page, /login included. Loaded only then (a dynamic import keeps it out of the initial bundle); if its
    // chunk can't load, a plain alert says the same and reloads.
    const tokens = inject(TokenStore);
    effect(() => {
      if (tokens.changedElsewhere()) untracked(() => void this.showSessionChangedNotice());
    });
    // A file that waits for a press on an iPhone or an iPad (association_docs#312, #260): a window over whatever is open, gone with the page.
    effect(() => {
      const waiting = fileToSave();
      if (waiting) untracked(() => this.offerFile(waiting).catch((error: unknown) => this.errors.toastFailure(error, 'تعذّر عرض الملف.')));
    });
  }

  private async offerFile({ file, use }: WaitingFile): Promise<void> {
    fileToSave.set(null);
    const left = this.overAll.ask();
    const { SaveFileWindow } = await import('@layout/home-screen-app/save-file-window');
    if (left()) return;
    this.overAll.show(SaveFileWindow, { file, use }).instance.closed.subscribe(() => this.overAll.close());
  }

  private async showSessionChangedNotice(): Promise<void> {
    if (this.noticeShown) return;
    this.noticeShown = true;
    try {
      const { SessionChangedNotice } = await import('@layout/session-notice/session-changed-notice');
      this.container.createComponent(SessionChangedNotice);
    } catch {
      window.alert(SESSION_CHANGED_TEXT);
      window.location.reload();
    }
  }
}
