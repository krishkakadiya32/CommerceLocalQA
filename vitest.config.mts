import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
