//  @ts-check

import { tanstackConfig } from '@tanstack/eslint-config'

export default [
  ...tanstackConfig,
  {
    rules: {
      'import/no-cycle': 'off',
      'import/order': 'off',
      'sort-imports': 'off',
      '@typescript-eslint/array-type': 'off',
      '@typescript-eslint/require-await': 'off',
      'pnpm/json-enforce-catalog': 'off',
      // Los datos llegan de columnas JSON y de copias antiguas del prototipo: mantenemos
      // comprobaciones defensivas aunque el tipo diga que el valor siempre existe.
      '@typescript-eslint/no-unnecessary-condition': 'off',
    },
  },
  {
    ignores: [
      'eslint.config.js',
      'prettier.config.js',
      '.output/**',
      '.nitro/**',
      '.tanstack/**',
      'drizzle/**',
      'docs/**',
      'test-results/**',
      'playwright-report/**',
      '.e2e-data/**',
      'src/routeTree.gen.ts',
    ],
  },
]
