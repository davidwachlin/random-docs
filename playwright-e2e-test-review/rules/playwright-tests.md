---
paths:
  - "e2e/**/*.ts"
  - "**/*.spec.ts"
  - "playwright.config.ts"
---

# Writing Playwright e2e tests (Angular app)

Adapted from github/awesome-copilot `playwright-typescript.instructions.md` (MIT), using playwright-cli instead of MCP. Adjust the `paths` globs above to the suite's `testDir`.

- **Locators:** `getByRole` → `getByLabel` → `getByText` → `getByTestId`. No CSS/XPath, no Angular internals (`.mat-mdc-*`, `.cdk-*`, `_ngcontent`, `ng-reflect-*`). Don't guess names: get them with `playwright-cli snapshot` and `playwright-cli generate-locator <ref> --raw`.
- **Assertions:** web-first and awaited (`await expect(locator).toHaveText()`). Never `expect(await locator.isVisible())`. Use `toMatchAriaSnapshot` to check a region's structure; `toHaveCount`, `toHaveText`/`toContainText`, `toHaveURL` where they fit. Assert the user-visible outcome, not just navigation.
- **Waiting:** rely on auto-waiting. No `waitForTimeout`, no `networkidle`, no `waitForSelector`; no raised default timeouts.
- **Structure:** `import { test, expect } from '@playwright/test'`; group a feature in `test.describe`; shared navigation/setup in `beforeEach` or a fixture; `test.step` for multi-part flows. One behavior per test; title states it ("filters orders by status").
- **Data and isolation:** each test creates or selects its own data; no order dependence; `baseURL` from config, no hard-coded URLs or credentials.
- **Angular CDK/Material:** menus, `mat-select` options, autocomplete and dialogs render in the CDK overlay at the end of `<body>`: locate them from `page`, not inside the component. `mat-select` isn't a native select: click the combobox, then the option. In `cdk-virtual-scroll-viewport` only visible rows exist in the DOM: don't count all rows.
- **Running:** `PLAYWRIGHT_HTML_OPEN=never npx playwright test <file> --reporter=line`. For a failure, use the playwright-cli skill's debug flow (`--debug=cli` + `playwright-cli attach`), not added waits or retries.
- Before calling tests done: they pass, locators are unambiguous (no strict-mode violations), and `npx eslint` on the changed files is clean.
