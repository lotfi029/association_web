import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query, type Created } from './kitchen-http';
import type {
  AddRecipeIngredientRequest,
  CreateDestinationCommand,
  CreateMealCategoryCommand,
  CreateMealCommand,
  CreateRecipeVersionRequest,
  DestinationItem,
  KitchenStoreLink,
  MealCategoryItem,
  MealDetail,
  MealSummary,
  RecipeVersionDetail,
  UpdateDestinationRequest,
  UpdateMealCategoryRequest,
  UpdateMealRequest,
  UpdateRecipeIngredientRequest,
  UpdateRecipeVersionRequest,
} from './models/kv2.model';

/** KW1 (KITCHEN-V2-WEB-PLAN §2): `Kitchen.Infrastructure/Endpoints/MasterEndpoints.cs` — meal categories, meals, recipe versions,
 * destinations and the kitchen's store link. Reads `Kitchen.Meals.View` / `Kitchen.Destinations.View`; writes their Create /
 * Update / ChangeStatus / Manage. */
@Injectable({ providedIn: 'root' })
export class KitchenMastersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/kitchen';

  categories(includeInactive = false) {
    return this.http.get<readonly MealCategoryItem[]>(`${this.base}/meal-categories`, { params: query({ includeInactive }) });
  }
  createCategory(command: CreateMealCategoryCommand) {
    return this.http.post<Created>(`${this.base}/meal-categories`, command);
  }
  updateCategory(id: string, request: UpdateMealCategoryRequest) {
    return this.http.put<void>(`${this.base}/meal-categories/${id}`, request);
  }
  setCategoryActive(id: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/meal-categories/${id}/active`, { isActive });
  }

  meals(filters: { readonly search?: string | null; readonly categoryId?: string | null; readonly includeInactive?: boolean } = {}) {
    return this.http.get<readonly MealSummary[]>(`${this.base}/meals`, { params: query(filters) });
  }
  meal(id: string) {
    return this.http.get<MealDetail>(`${this.base}/meals/${id}`);
  }
  createMeal(command: CreateMealCommand) {
    return this.http.post<Created>(`${this.base}/meals`, command);
  }
  updateMeal(id: string, request: UpdateMealRequest) {
    return this.http.put<void>(`${this.base}/meals/${id}`, request);
  }
  setMealActive(id: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/meals/${id}/active`, { isActive });
  }

  createVersion(mealId: string, request: CreateRecipeVersionRequest) {
    return this.http.post<Created>(`${this.base}/meals/${mealId}/recipe-versions`, request);
  }
  version(id: string) {
    return this.http.get<RecipeVersionDetail>(`${this.base}/recipe-versions/${id}`);
  }
  updateVersion(id: string, request: UpdateRecipeVersionRequest) {
    return this.http.put<void>(`${this.base}/recipe-versions/${id}`, request);
  }
  addIngredient(versionId: string, request: AddRecipeIngredientRequest) {
    return this.http.post<Created>(`${this.base}/recipe-versions/${versionId}/ingredients`, request);
  }
  updateIngredient(versionId: string, ingredientId: string, request: UpdateRecipeIngredientRequest) {
    return this.http.put<void>(`${this.base}/recipe-versions/${versionId}/ingredients/${ingredientId}`, request);
  }
  removeIngredient(versionId: string, ingredientId: string) {
    return this.http.delete<void>(`${this.base}/recipe-versions/${versionId}/ingredients/${ingredientId}`);
  }
  /** One current version per meal. */
  activateVersion(id: string) {
    return this.http.post<void>(`${this.base}/recipe-versions/${id}/activate`, {});
  }
  /** A frozen version never changes; the way to change it is a copy (`copyFromVersionId`). */
  freezeVersion(id: string) {
    return this.http.post<void>(`${this.base}/recipe-versions/${id}/freeze`, {});
  }

  destinations(filters: { readonly search?: string | null; readonly type?: string | null; readonly includeInactive?: boolean } = {}) {
    return this.http.get<readonly DestinationItem[]>(`${this.base}/destinations`, { params: query(filters) });
  }
  createDestination(command: CreateDestinationCommand) {
    return this.http.post<Created>(`${this.base}/destinations`, command);
  }
  updateDestination(id: string, request: UpdateDestinationRequest) {
    return this.http.put<void>(`${this.base}/destinations/${id}`, request);
  }
  setDestinationActive(id: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/destinations/${id}/active`, { isActive });
  }

  /** `Kitchen.Kitchens.View`: the kitchen's V3 store warehouse. */
  storeLink(kitchenId: string) {
    return this.http.get<KitchenStoreLink>(`/api/kitchens/${kitchenId}/store`);
  }
}
