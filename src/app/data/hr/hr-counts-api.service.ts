import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';

/** The sizes of the HR lists, for a page outside HR (the lists themselves are read by their own pages). */
@Injectable({ providedIn: 'root' })
export class HrCountsApiService {
  private readonly http = inject(HttpClient);

  /** `HR.Employees.View`. */
  activeEmployees() {
    return this.http.get<{ readonly totalCount: number }>('/api/employees', { params: { status: 'Active', page: 0, pageSize: 1 } }).pipe(map((p) => p.totalCount));
  }

  /** `HR.Departments.View`: the departments in use. */
  departments() {
    return this.http.get<readonly unknown[]>('/api/departments').pipe(map((rows) => rows.length));
  }
}