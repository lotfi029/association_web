/**
 * The shape of every API failure — RFC7807 ProblemDetails from `ResultHttpExtensions.ToProblem`
 * (Api/BuildingBlocks.Web/Results/ResultHttpExtensions.cs), read from the API source, not
 * guessed. `title` is the stable error code (e.g. `"Leave.MaxHoursPerRequestExceeded"`) — switch
 * on this, never on `detail`'s wording. `errors` is field-keyed for FluentValidation failures,
 * with keys that are PascalCase C# property paths (`"FirstNameAr"`, `"Settings.MaxHoursPerRequest"`),
 * not camelCase wire names — the one place PascalCase leaks (G3's note).
 */
export interface ApiProblemDetails {
  readonly type?: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly errors?: Record<string, readonly string[]>;
}

export function isApiProblemDetails(value: unknown): value is ApiProblemDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { title?: unknown }).title === 'string' &&
    typeof (value as { status?: unknown }).status === 'number'
  );
}
