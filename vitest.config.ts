import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['**/*.test.ts'],
    // Many tests build the package and set it up in a home of their own, and five seconds is too short on a busy computer.
    testTimeout: 20_000,
    hookTimeout: 120_000,
    exclude: [...configDefaults.exclude, '**/dist/**'],
  },
})
