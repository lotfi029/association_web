import { Component } from '@angular/core';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPartsTab, type KitchenPart } from '../shared/kitchen-parts-tab';
import { ProductionLinesList } from './production-lines-list';
import { ProductionRunsList } from './production-runs-list';

/** K-R5: «بنود الإنتاج» holds the lines and, behind the switch, their runs (the old «دفعات التشغيل» tab). */
@Component({
  selector: 'app-lines-and-runs-tab',
  imports: [KitchenPartsTab],
  template: `<app-kitchen-parts-tab label="بنود الإنتاج" [parts]="parts" />`,
})
export class LinesAndRunsTab {
  protected readonly parts: readonly KitchenPart[] = [
    { id: 'lines', label: 'البنود', anyOf: [KitchenPermissions.Production.View], component: ProductionLinesList },
    { id: 'runs', label: 'دفعات التشغيل', anyOf: [KitchenPermissions.Production.View], component: ProductionRunsList },
  ];
}
