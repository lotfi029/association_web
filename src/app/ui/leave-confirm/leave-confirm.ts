import { Component, viewChild } from '@angular/core';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';

/** The one question before a page with unsaved changes is left (`leaveGuard`). */
@Component({
  selector: 'ams-leave-confirm',
  imports: [AmsConfirmDialog],
  template: `
    <ams-confirm-dialog
      title="تغييرات لم تُحفظ"
      description="غيّرت في هذه الصفحة ولم تحفظ. إن خرجت الآن ضاع ما كتبته."
      confirmLabel="تجاهل التغييرات"
      cancelLabel="متابعة التعديل"
    />
  `,
  host: { style: 'display: contents' },
})
export class AmsLeaveConfirm {
  private readonly dialog = viewChild.required(AmsConfirmDialog);

  /** A page's `mayLeave`: it asks only about unsaved changes, and while a save runs nobody leaves. */
  mayLeave(page: { readonly saving: boolean; readonly changed: boolean }): boolean | Promise<boolean> {
    if (page.saving) return false;
    if (!page.changed) return true;
    const dialog = this.dialog();
    // Answered: it closes itself, because what was left may stay on screen (a window over its list, another version).
    return dialog.request().then((leaves) => {
      dialog.close();
      return leaves;
    });
  }
}
