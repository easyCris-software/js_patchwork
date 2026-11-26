import { configDefaults, defineConfig } from 'vitest/config'

const performanceFile = 'test/recipe/perf.test.ts'

export default defineConfig({
  test: {
    // Run the wall-clock budgets before the unit workers compete for CPU.
    projects: [
      { test: { name: 'timing', include: [performanceFile], sequence: { groupOrder: 0 } } },
      { test: { name: 'unit', include: ['test/**/*.test.ts'], exclude: [...configDefaults.exclude, performanceFile], sequence: { groupOrder: 1 } } },
    ],
  },
})
