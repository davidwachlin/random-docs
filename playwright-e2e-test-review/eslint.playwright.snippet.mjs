// Add to the repo's eslint.config.js (flat config). Adjust 'e2e/**' to the Playwright testDir.
//   npm i -D eslint-plugin-playwright typescript-eslint
import tseslint from 'typescript-eslint';
import playwright from 'eslint-plugin-playwright';

export default [
  // ...existing Angular config (angular-eslint etc.)
  {
    ...playwright.configs['flat/recommended'],
    files: ['e2e/**/*.ts'],
    rules: {
      ...playwright.configs['flat/recommended'].rules,
      // Raise from warn to error: these hide bugs or cause flakes.
      'playwright/no-wait-for-timeout': 'error',
      'playwright/no-force-option': 'error',
      'playwright/no-conditional-in-test': 'error',
      'playwright/no-conditional-expect': 'error',
      'playwright/expect-expect': 'error',
      'playwright/no-skipped-test': ['warn', { allowConditional: true }],
      // Off by default; useful for this codebase.
      'playwright/no-raw-locators': 'warn',            // CSS/XPath -> getByRole/getByLabel/getByTestId
      'playwright/no-nth-methods': 'warn',             // .first()/.nth()/.last() need a reason
      'playwright/require-annotation-reason': 'warn',  // skip/fixme must say why
      'playwright/no-commented-out-tests': 'warn',
    },
  },
  {
    // Type-aware: catches unawaited actions (locator.click() without await), which
    // playwright/missing-playwright-await does not. Needs a tsconfig that includes e2e/**.
    files: ['e2e/**/*.ts'],
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
];
