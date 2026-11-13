import { httpResource } from '@angular/common/http';
import { computed, resource } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';

/**
 * RVF (H8): Angular 22's `resource.value()` THROWS (`ResourceValueError`) while the resource is in the error state. Every
 * `computed` / template that read `.value()` without `hasValue()` first broke its whole page on one failed read (a 500,
 * a network drop) instead of showing the page's error state. These wrappers have the same signature as the Angular
 * functions; their `value` is `undefined` in the error state and the resource's own `error()` / `status()` still say what
 * happened. Every resource in the app is created through them - `scripts/resource-gate.sh` (CI) fails on a direct call.
 * `value.set` / `value.update` still write the underlying resource.
 */
function guard<R extends object>(ref: R): R {
  const r = ref as unknown as {
    hasValue(): boolean;
    value: (() => unknown) & { set(v: unknown): void; update(fn: (v: unknown) => unknown): void };
  };
  const safe = computed(() => (r.hasValue() ? r.value() : undefined));
  const value = Object.assign(safe, {
    set: (v: unknown) => r.value.set(v),
    update: (fn: (v: unknown) => unknown) => r.value.update(fn),
  });
  return new Proxy(ref, {
    get(target, property) {
      if (property === 'value') return value;
      const member = Reflect.get(target, property, target) as unknown;
      return typeof member === 'function' && property !== 'constructor' ? (member as (...a: unknown[]) => unknown).bind(target) : member;
    },
  });
}

export const safeHttpResource = ((...args: Parameters<typeof httpResource>) =>
  guard((httpResource as (...a: unknown[]) => object)(...args))) as typeof httpResource;

export const safeRxResource = ((...args: Parameters<typeof rxResource>) =>
  guard((rxResource as (...a: unknown[]) => object)(...args))) as typeof rxResource;

export const safeResource = ((...args: Parameters<typeof resource>) =>
  guard((resource as (...a: unknown[]) => object)(...args))) as typeof resource;
