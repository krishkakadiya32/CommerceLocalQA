import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Database-backed suites each own a Prisma pool; keep aggregate local/CI
    // connections bounded so parallel tenants do not starve one another.
    maxWorkers: 4,
    include: ['apps/**/*.test.ts', 'packages/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/generated/**'],
    coverage: { reporter: ['text', 'html'] },
    server: {
      deps: {
        external: [/packages[\\/]db[\\/]dist/, /packages[\\/]shared[\\/]dist/],
      },
    },
  },
});
