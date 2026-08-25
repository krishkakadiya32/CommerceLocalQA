import baseConfig from './packages/config/eslint/base.mjs';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/dist/**',
      '**/coverage/**',
      '**/generated/**',
      '**/.codex-temp/**',
    ],
  },
  ...baseConfig,
];
