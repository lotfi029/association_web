import { Component, inject, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { AmsDrawerPage } from '@ui/drawer/drawer-page';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { EmployeeRecord } from '../record/employee-record';

/**
 * «ملف الموظف» as a page, `/employees/:id` (association_docs#174): the employee's side window rendered inline
 * (`amsDrawerPage`), so the tabs, the facts and the buttons are the window's own. The window's «فتح كصفحة» brings its open
 * tab along (`?tab=`).
 */
@Component({
  selector: 'app-employee-profile-page',
  imports: [AmsDrawerPage, AmsPageFrame, EmployeeRecord],
  template: `
    <ams-page-frame>
      <div amsDrawerPage>
        <app-employee-record [employeeId]="id()" [startTab]="tab()" [inPage]="true" />
      </div>
    </ams-page-frame>
  `,
})
export class EmployeeProfilePage {
  private readonly route = inject(ActivatedRoute);
  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly tab = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('tab'))), { initialValue: this.route.snapshot.queryParamMap.get('tab') });
  private readonly record = viewChild.required(EmployeeRecord);

  /** The route's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.record().mayLeave();
  }
}
