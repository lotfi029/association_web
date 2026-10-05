import { Component } from '@angular/core';
import { AmsEmpty } from '@ui/empty/empty';

/** R2W0: the placeholder of a Finance rev. 2 tab until its step builds it — the nav never dead-ends. */
@Component({
  selector: 'app-r2-placeholder-tab',
  imports: [AmsEmpty],
  template: `<ams-empty message="قيد الإنشاء" />`,
})
export class R2PlaceholderTab {}
