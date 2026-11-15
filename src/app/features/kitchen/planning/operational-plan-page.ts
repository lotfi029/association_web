import { Component } from '@angular/core';
import { AmsEmpty } from '@ui/empty/empty';

/** KW0 placeholder - the `/kitchen/operational-plans/:id` page, replaced by its phase. Reads the id from `ActivatedRoute` (`paramMap 'id'`). */
@Component({
  selector: 'app-kitchen-operational-plan-page',
  imports: [AmsEmpty],
  template: `<ams-empty message="قيد الإعداد" />`,
})
export class OperationalPlanPage {}
