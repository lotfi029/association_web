import { Component } from '@angular/core';
import { LookupPanel } from '../panel/lookup-panel';

/**
 * H3 — the two lookup screens, side by side in `.half` (ported globally into `styles.scss`,
 * collapsing to one column below `bp-tablet` per the prototype's own `vLookups()`). These are
 * the two endpoints an HR user needs for the employee-create dropdowns and cannot reach
 * (decision 1's `Settings.View` gap) — see `employee-create-form`'s own dropdown-403 message,
 * which now points here.
 */
@Component({
  selector: 'app-lookups-page',
  imports: [LookupPanel],
  templateUrl: './lookups-page.html',
  styleUrl: './lookups-page.scss',
})
export class LookupsPage {}
