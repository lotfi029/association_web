import { Component } from '@angular/core';
import { AmsEmpty } from '@ui/empty/empty';

/** KW0 placeholder - KW7 builds the season report from `GET /api/kitchen/reports/season/{id}`. Calls no route. */
@Component({
  selector: 'app-kitchen-season-report-page',
  imports: [AmsEmpty],
  template: `<ams-empty message="قيد الإعداد" />`,
})
export class SeasonReportPage {}
