import { Component } from '@angular/core';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenPartsTab, type KitchenPart } from '../shared/kitchen-parts-tab';
import { KitchenTransfersList } from './kitchen-transfers-list';
import { MaterialRequestsList } from './material-requests-list';

/** K-R5: «طلبات المواد والاستلام» = the material requests and the transfers they bring into the store. */
@Component({
  selector: 'app-requests-and-transfers-tab',
  imports: [KitchenPartsTab],
  template: `<app-kitchen-parts-tab label="طلبات المواد والاستلام" [parts]="parts" />`,
})
export class RequestsAndTransfersTab {
  protected readonly parts: readonly KitchenPart[] = [
    { id: 'material-requests', label: 'طلبات المواد', anyOf: [KitchenPermissions.MaterialRequests.View], component: MaterialRequestsList },
    { id: 'transfers', label: 'الاستلام من المخزن', anyOf: [KitchenPermissions.Deliveries.View], component: KitchenTransfersList },
  ];
}
