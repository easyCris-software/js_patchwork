import { configDefaults, defineConfig } from 'vitest/config'

// The Node suite as Stryker runs it (npm run mutate): instrumented code cannot meet a timing budget, so the file
// with the 2 ms compose timing test is left out; its export checks exercise no mutable logic.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'test/recipe/perf.test.ts'],
  },
})
