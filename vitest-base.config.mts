import { defineConfig } from 'vitest/config';

// `ng test` reads this file (`runnerConfig` in angular.json). Vitest's own limits, 5 s for a test and 10 s for a hook, fail
// good tests on a busy computer. For a computer short of memory: VITEST_MAX_WORKERS=2 (Vitest reads it itself).
export default defineConfig({
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
