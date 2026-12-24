import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type Provider, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import type { MealDetail, MealSummary, RecipeIngredientItem, RecipeVersionDetail, RecipeVersionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** The meal specs' records and the services around them; the API itself is faked at the HTTP edge. */
export const MEAL_ID = '0193a000-0000-7000-8000-000000000001';
export const V1 = '0193a000-0000-7000-8000-000000000011';
export const V2 = '0193a000-0000-7000-8000-000000000012';
export const V3 = '0193a000-0000-7000-8000-000000000013';
export const MEALS = '/api/kitchen/meals';
export const VERSIONS = '/api/kitchen/recipe-versions';
export const CATEGORIES = '/api/kitchen/meal-categories';

const P = 'Kitchen.Meals';
export const VIEW = `${P}.View`;
export const CREATE = `${P}.Create`;
export const UPDATE = `${P}.Update`;
export const CHANGE_STATUS = `${P}.ChangeStatus`;
export const DELETE = `${P}.Delete`;
export const COSTING = 'Kitchen.Costing.View';
/** What the seeded roles hold of the meals (`KitchenRoleSeeder.cs`). */
export const COOK: readonly string[] = [VIEW];
export const MANAGER: readonly string[] = [VIEW, CREATE, UPDATE, CHANGE_STATUS, DELETE, COSTING];

export function meal(over: Partial<MealSummary> = {}): MealSummary {
  return {
    id: MEAL_ID, code: 'MEAL_0001', nameAr: 'أرز بالدجاج', categoryId: 'c1', categoryNameAr: 'وجبات رئيسية', unitLabel: 'علبة', shelfLife: 24,
    shelfLifeUnit: 'Hours', shelfLifeHours: 24, description: null, isActive: true, currentVersionId: V2, currentVersionCode: 'RCP_0002', versionCount: 2, ...over,
  };
}

/** Version 2 unless told otherwise: the current one, frozen by a production line. */
export function version(over: Partial<RecipeVersionSummary> = {}): RecipeVersionSummary {
  return {
    id: V2, code: 'RCP_0002', nameAr: 'بالبصل المحمّر', version: 2, mode: 'PerMeal', yieldServings: 1, isCurrent: true, isFrozen: true,
    frozenAtUtc: '2026-12-20T08:00:00Z', ingredientCount: 2, ...over,
  };
}
/** A version that can still be edited. */
export const draft = (over: Partial<RecipeVersionSummary> = {}): RecipeVersionSummary =>
  version({ id: V3, code: 'RCP_0003', nameAr: 'تجربة', version: 3, isCurrent: false, isFrozen: false, frozenAtUtc: null, ...over });

export function mealDetail(versions: readonly RecipeVersionSummary[] = [version()], over: Partial<MealSummary> = {}): MealDetail {
  const current = versions.find((v) => v.isCurrent);
  return { meal: meal({ currentVersionId: current?.id ?? null, currentVersionCode: current?.code ?? null, versionCount: versions.length, ...over }), versions };
}

export function ingredient(over: Partial<RecipeIngredientItem> = {}): RecipeIngredientItem {
  const qty = over.qty ?? 0.12;
  return {
    id: 'i-rice', itemId: 'rice', itemCode: 'ITM_1', itemNameAr: 'أرز أبيض', isTemplate: false, uomId: 'kg', qty, conversionFactor: 1, stockQty: qty,
    perServingStockQty: qty, notes: null, unitPrice: 30, priceSource: 'Stock', costPerServing: 3.6, ...over,
  };
}
export const chicken = (over: Partial<RecipeIngredientItem> = {}): RecipeIngredientItem =>
  ingredient({ id: 'i-chicken', itemId: 'chicken', itemCode: 'ITM_2', itemNameAr: 'دجاج', qty: 0.15, costPerServing: 15, ...over });

export function recipe(v: RecipeVersionSummary = version(), ingredients: readonly RecipeIngredientItem[] = [ingredient(), chicken()], over: Partial<RecipeVersionDetail> = {}): RecipeVersionDetail {
  return {
    version: { ...v, ingredientCount: ingredients.length }, mealId: MEAL_ID, mealNameAr: 'أرز بالدجاج', ingredients, costPerServing: 18.6,
    costPerBatch: 18.6 * v.yieldServings, unpricedCount: 0, ...over,
  };
}
/** The same recipe as the API sends it to who may not see costs. */
export function recipeWithoutCost(v?: RecipeVersionSummary): RecipeVersionDetail {
  const r = recipe(v);
  return { ...r, costPerServing: null, costPerBatch: null, ingredients: r.ingredients.map((i) => ({ ...i, unitPrice: null, costPerServing: null })) };
}

export function mealProviders(held: readonly string[]): Provider[] {
  const item = (id: string, nameAr: string) => [id, { id, nameAr, unitNameAr: 'كجم', stockUomId: 'kg' }] as const;
  return [
    provideHttpClient(),
    provideHttpClientTesting(),
    { provide: AMS_WINDOW_PLACEMENT, useValue: 'side' },
    { provide: PermissionService, useValue: { has: (p: string) => held.includes(p), hasAny: (ps: readonly string[]) => ps.some((p) => held.includes(p)) } },
    {
      provide: ReferenceStore,
      useValue: {
        items: signal(new Map([item('rice', 'أرز أبيض'), item('chicken', 'دجاج')])),
        units: signal(new Map([['kg', { id: 'kg', nameAr: 'كجم' }], ['g', { id: 'g', nameAr: 'جرام' }]])),
        resolveItems: () => undefined,
      },
    },
  ] as Provider[];
}
