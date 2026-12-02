import { Component } from '@angular/core';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPartsTab, type KitchenPart } from '../shared/kitchen-parts-tab';
import { KitchenReturnsList } from './kitchen-returns-list';
import { WriteOffsList } from './write-offs-list';

/** K-R5: «المرتجعات والإتلاف» = what goes back to a warehouse and what is written off. */
@Component({
  selector: 'app-returns-and-write-offs-tab',
  imports: [KitchenPartsTab],
  template: `<app-kitchen-parts-tab label="المرتجعات والإتلاف" [parts]="parts" />`,
})
export class ReturnsAndWriteOffsTab {
  protected readonly parts: readonly KitchenPart[] = [
    { id: 'returns', label: 'مرتجعات للمخزن', anyOf: [KitchenPermissions.MaterialReturns.View], component: KitchenReturnsList },
    { id: 'write-offs', label: 'إتلاف المواد', anyOf: [KitchenPermissions.MaterialWriteOffs.View], component: WriteOffsList },
  ];
}
