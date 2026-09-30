/**
 * W4 (KS-W1 W5). `GET /api/kitchen/staff-dashboard?kitchenId=` and `GET /api/kitchen/staff/by-employee/{id}` — read
 * verbatim from `Kitchen.Contracts/Kitchens/KitchenStaffDashboardContracts.cs` (KS-A1 S11). Names are resolved
 * server-side (no GUID-only rows). `Kitchen.Kitchens.View` OR `HR.Employees.View`; HR and `ViewAll` see every kitchen,
 * other callers their kitchen scope (FIX-1 A6: a department manager's HR view is scope-limited too).
 */
export interface KitchenStaffDashboardRow {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly jobTitleAr: string | null;
  readonly departmentAr: string | null;
  readonly kitchenId: string;
  readonly kitchenNameAr: string;
  readonly assignedFrom: string;
  readonly isActive: boolean;
  readonly onLeaveToday: boolean;
  readonly leaveTypeNameAr: string | null;
}

export interface KitchenStaffDashboardKpis {
  readonly activeKitchens: number;
  readonly totalStaff: number;
  readonly onLeaveToday: number;
  readonly kitchensWithNoStaff: number;
  readonly employeesInMoreThanOneKitchen: number;
}

export interface KitchenStaffDashboard {
  readonly kpis: KitchenStaffDashboardKpis;
  readonly rows: readonly KitchenStaffDashboardRow[];
}

/** The kitchens one employee works in — the HR employee drawer's «المطابخ». */
export interface EmployeeKitchenItem {
  readonly kitchenId: string;
  readonly kitchenNameAr: string;
  readonly isActive: boolean;
  readonly assignedFrom: string;
}
