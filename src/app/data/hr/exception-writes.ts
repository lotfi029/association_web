import { Injectable } from '@angular/core';
import { Writes } from './writes';

/** Every exception saved or cancelled in the app, so that whatever shows exceptions elsewhere on the page reads them again. */
@Injectable({ providedIn: 'root' })
export class ExceptionWrites extends Writes {}
