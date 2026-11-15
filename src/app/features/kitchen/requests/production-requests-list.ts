import { Component } from '@angular/core';
import { AmsEmpty } from '@ui/empty/empty';

/** KW0 placeholder - replaced by its phase (KITCHEN-V2-WEB-PLAN §5). Calls no route. */
@Component({
  selector: 'app-kitchen-production-requests-list',
  imports: [AmsEmpty],
  template: `<ams-empty message="قيد الإعداد" />`,
})
export class ProductionRequestsList {}
