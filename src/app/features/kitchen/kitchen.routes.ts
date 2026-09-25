import { Routes } from '@angular/router';
import { KitchenPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const shellPage = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/**
 * M0. Placeholder leaves only — `docs/WEB-MODULES-PLAN.md` §3.2's Kitchen route list, split
 * across M6/M7/M8 per §4's session table: M6 is kitchen setup/materials (kitchens+staff, meals,
 * material requests/deliveries/stock/write-offs/returns), M7 is production/meals (production
 * orders, meal batches, meal distributions, meal waste, production plans), M8 is reports and the
 * Kitchen dashboard.
 */
export const KITCHEN_ROUTES: Routes = [
  {
    path: 'dashboard',
    canMatch: [permissionGuard(KitchenPermissions.Dashboard.View)],
    loadComponent: shellPage,
    data: { title: 'لوحة المطبخ', message: 'قيد التنفيذ في M8.' },
  },
  {
    path: 'requests',
    canMatch: [permissionGuard(KitchenPermissions.MaterialRequests.View)],
    loadComponent: shellPage,
    data: { title: 'طلبات المواد', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'deliveries',
    canMatch: [permissionGuard(KitchenPermissions.Deliveries.View)],
    loadComponent: shellPage,
    data: { title: 'الاستلام من المخزن', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'stock',
    canMatch: [permissionGuard(KitchenPermissions.Stock.View)],
    loadComponent: shellPage,
    data: { title: 'مخزون المطبخ', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'write-offs',
    canMatch: [permissionGuard(KitchenPermissions.MaterialWriteOffs.View)],
    loadComponent: shellPage,
    data: { title: 'إتلاف المواد', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'returns',
    canMatch: [permissionGuard(KitchenPermissions.MaterialReturns.View)],
    loadComponent: shellPage,
    data: { title: 'مرتجعات للمخزن', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'meals',
    canMatch: [permissionGuard(KitchenPermissions.Meals.View)],
    loadComponent: shellPage,
    data: { title: 'الوجبات والوصفات', message: 'قيد التنفيذ في M6.' },
  },
  {
    path: 'production',
    canMatch: [permissionGuard(KitchenPermissions.Production.View)],
    loadComponent: shellPage,
    data: { title: 'أوامر الإنتاج', message: 'قيد التنفيذ في M7.' },
  },
  {
    path: 'meal-batches',
    canMatch: [permissionGuard(KitchenPermissions.Stock.View)],
    loadComponent: shellPage,
    data: { title: 'الوجبات الجاهزة', message: 'قيد التنفيذ في M7.' },
  },
  {
    path: 'distributions',
    canMatch: [permissionGuard(KitchenPermissions.MealDistributions.View)],
    loadComponent: shellPage,
    data: { title: 'صرف الوجبات', message: 'قيد التنفيذ في M7.' },
  },
  {
    path: 'waste',
    canMatch: [permissionGuard(KitchenPermissions.MealWaste.View)],
    loadComponent: shellPage,
    data: { title: 'هدر الوجبات', message: 'قيد التنفيذ في M7.' },
  },
  {
    path: 'plans',
    canMatch: [permissionGuard(KitchenPermissions.Plans.View)],
    loadComponent: shellPage,
    data: { title: 'خطط الإنتاج', message: 'قيد التنفيذ في M7.' },
  },
  {
    path: 'reports/:key',
    canMatch: [permissionGuard(KitchenPermissions.Reports.View)],
    loadComponent: shellPage,
    data: { title: 'تقارير المطبخ', message: 'قيد التنفيذ في M8.' },
  },
  {
    path: 'kitchens',
    canMatch: [permissionGuard(KitchenPermissions.Kitchens.View)],
    loadComponent: shellPage,
    data: { title: 'المطابخ والطاقم', message: 'قيد التنفيذ في M6.' },
  },
];
