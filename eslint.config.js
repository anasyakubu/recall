import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist', '**/node_modules', '**/cdk.out', '**/.vercel', '.local', 'e2e/test-results', 'design-references'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports', disallowTypeAnnotations: false }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      // Text from files is cleaned of control characters, which needs them in patterns.
      'no-control-regex': 'off',
      eqeqeq: ['error', 'smart'],
    },
  },
  { files: ['apps/web/src/**/*.{ts,tsx}'], languageOptions: { globals: globals.browser }, plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' } },
  { files: ['apps/web/public/**'], languageOptions: { globals: globals.browser } },
  { files: ['scripts/**', '**/scripts/**', 'e2e/**', 'infra/**', 'apps/api/src/local.ts', '**/*.mjs'], rules: { 'no-console': 'off' } },
);
