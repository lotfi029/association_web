import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { leaveGuard } from '@core/router/leave-guard';
import type { MealDetail, RecipeVersionDetail } from '@data/kitchen/models/kv2.model';
import { reader } from '../meals-out/hand-out.fixture';
import { draft, MANAGER, mealDetail, MEAL_ID, mealProviders, MEALS, recipe, V1, V3, version, VERSIONS } from './meal.fixture';
import { MealPage } from './meal-page';
import { MealsList } from './meals-list';
import { RecipeVersionPage } from './recipe-version-page';

export const ONE = `${MEALS}/${MEAL_ID}`;
/** Version 2 is current and frozen, 3 can be edited, 1 is an old frozen one. */
export const THREE = (): MealDetail => mealDetail([version({ id: V1, code: 'RCP_0001', nameAr: 'الأولى', version: 1, isCurrent: false }), version(), draft()]);
export const OF_DRAFT = (): RecipeVersionDetail => recipe(draft());

/** The meal's screens behind their real addresses, with the API faked at the HTTP edge. */
export function mealScreens() {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  const go = async (held: readonly string[], to: string): Promise<void> => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'list', component: MealsList },
          { path: 'kitchen/production', children: [] },
          { path: 'kitchen/masters/meals/:id', component: MealPage, canDeactivate: [leaveGuard] },
          { path: 'kitchen/recipe-versions/:id', component: RecipeVersionPage },
        ]),
        ...mealProviders(held),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create(to);
    await settle();
  };
  /** Answers the reads of the open meal and of the version on screen. */
  const answer = async (m: MealDetail | null, r: RecipeVersionDetail | null): Promise<void> => {
    await settle();
    if (m) http.expectOne({ method: 'GET', url: ONE }).flush(m);
    await settle();
    if (r) http.expectOne({ method: 'GET', url: `${VERSIONS}/${r.version.id}` }).flush(r);
    await settle();
  };
  const open = async (held: readonly string[], m: MealDetail = mealDetail(), r: RecipeVersionDetail | null = recipe(), query = ''): Promise<void> => {
    await go(held, `/kitchen/masters/meals/${MEAL_ID}${query}`);
    await answer(m, r);
  };
  return {
    get http(): HttpTestingController {
      return http;
    },
    get harness(): RouterTestingHarness {
      return harness;
    },
    root,
    settle,
    go,
    answer,
    open,
    /** The meal's page at version 3, the one that can be edited. */
    openDraft: (held: readonly string[] = MANAGER): Promise<void> => open(held, THREE(), OF_DRAFT(), `?version=${V3}`),
    page: reader(root, settle),
    url: (): string => TestBed.inject(Router).url,
  };
}
