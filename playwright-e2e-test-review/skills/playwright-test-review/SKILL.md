---
name: playwright-test-review
description: Review Playwright e2e tests (*.spec.ts) in this Angular repo against best practices — lint first, then a severity checklist with Angular/CDK-specific checks, optional flake and can-it-fail checks. Use when asked to review, audit or check Playwright tests, before merging test changes, or after writing new e2e tests. Not for writing tests from scratch.
---

# Playwright test review

Find what makes tests pass when the feature is broken, flaky, or hard to maintain. Report findings with file:line and a concrete fix. Don't change anything until the user approves.

## 0. Scope

- Paths given → review those files (plus page objects/fixtures they import).
- Nothing given → changed tests only: `git diff --name-only origin/main...HEAD -- '*.spec.ts' '*.fixture.ts' '*.page.ts'`.
- Whole suite only if the user asks. For many files, review in batches and keep a running summary.
- Read `playwright.config.ts` once (baseURL, retries, timeouts, projects, webServer).

## 1. Lint first (deterministic, cheap)

```bash
npx eslint <files>
```
- If `eslint-plugin-playwright` isn't configured, say so, offer the setup (see the team doc), and continue with step 2. Don't install packages without asking.
- Lint findings go in the report as-is (rule name + line). Don't re-explain each one; spend the review on what lint can't see.
- Lint does NOT catch unawaited actions like `locator.click()` unless `@typescript-eslint/no-floating-promises` (type-aware) is on. Check for them by hand if it isn't.

## 2. Checklist by severity

### Blocking: the test can pass while the feature is broken
| Look for | Fix |
|---|---|
| No assertion on the outcome, or only `toHaveURL` after a submit | Assert the user-visible result (text, row, toast, state) |
| `expect(await locator.isVisible()).toBe(true)`, `expect(await locator.textContent())…`, `expect(await locator.count())…` | Web-first: `await expect(locator).toBeVisible()` / `toHaveText()` / `toHaveCount()` |
| Missing `await` on `expect(...)` or on an action | `await` every Playwright call |
| `if (await x.isVisible()) { expect… }`, assertions inside conditionals | Make the state deterministic and assert it |
| `try { … } catch {}` around steps or assertions | Remove; `expect.soft` if the test should continue |
| `{ force: true }` | Fix the cause (overlay, disabled state, animation) |
| `test.only`; `test.skip`/`fixme` without a reason and issue link | Remove, or add `{ annotation }`/comment with the issue |
| The asserted value is computed the same way the app computes it (test re-implements app logic) | Assert a fixed expected value |

### Major: flaky or brittle
| Look for | Fix |
|---|---|
| `page.waitForTimeout(...)` | Web-first assertion or `page.waitForResponse(...)` |
| `waitUntil: 'networkidle'`, `waitForLoadState('networkidle')` | Wait for the element or response that matters |
| `page.waitForSelector`, `waitForNavigation` | `await expect(locator).toBeVisible()`, `page.waitForURL()` |
| CSS/XPath selectors; Angular internals: `.mat-mdc-*`, `.cdk-*`, `[_ngcontent-*]`, `[ng-reflect-*]`, `nth-child` | `getByRole` / `getByLabel` / `getByText` / `getByTestId` |
| `.nth()` / `.first()` / `.last()` without a reason | Filter by text or scope to a container (`locator.filter({ hasText })`) |
| Data shared between tests (same user, same record name), or reliance on another test's leftovers | Unique data per test; set up state in a fixture or `beforeEach` |
| Hard-coded URLs, credentials, environment names | `baseURL`, env vars, fixtures |
| `page.evaluate` reaching into Angular (`ng.getComponent`, `window.ng`, services) to drive or check state | Drive and check through the UI (or API setup in a fixture) |
| Long fixed timeouts on actions/expects to "fix" slowness | Find what's slow; raise the specific timeout only with a comment |

### Angular / CDK specifics
| Look for | Fix |
|---|---|
| Menus, `mat-select` options, autocomplete, dialogs, tooltips located inside the component | They render in the CDK overlay container at the end of `<body>`. Locate at page level: `page.getByRole('option', { name })`, `getByRole('menuitem')`, `getByRole('dialog')` |
| `selectOption()` on a `mat-select` | Not a native `<select>`: click the trigger (`getByRole('combobox', { name })`), then `getByRole('option', { name }).click()` |
| `toHaveCount(total)` or iterating "all rows" in a `cdk-virtual-scroll-viewport` | Only visible rows are in the DOM. Assert visible rows, scroll the viewport to reach an item, or check totals through the UI's count/summary or the API |
| Waits for Angular to "settle" (zone stability, polling `ng`, timeouts after navigation) | Not needed: web-first assertions retry. Assert the content that should appear |
| Material animations causing `waitForTimeout` or `force` | Disable animations for e2e (noop animations / reduced motion in the test configuration), then remove the waits |
| Form fields located by placeholder or CSS inside `mat-form-field` | `getByLabel('Email')`. If that fails, the label isn't associated: an app accessibility bug worth reporting |
| Validation errors checked by class (`.mat-mdc-form-field-error`) | `getByText('Email is required')` or `getByRole('alert')` if the app uses one |

### Minor: maintainability
- Structure assertions on a region could be one `toMatchAriaSnapshot` instead of many single checks (and catches missing/extra elements).
- Title doesn't state the behavior ("test 3", "works") → "rejects login with an expired password".
- One test covers several behaviors → split; use `test.step` for long single flows.
- Same setup copied across files → fixture or page object.
- New validation or rule with only the happy path → ask for the negative/boundary case.
- Magic numbers/strings repeated → constants or test data builders.

## 3. Check suggested locators against the real page (playwright-cli)

Don't guess roles or accessible names. Use the playwright-cli skill:
- Page reachable directly: `playwright-cli open <baseURL + route>`, then `playwright-cli snapshot` (lists refs with roles and names), then `playwright-cli generate-locator <ref> --raw` for the exact locator to propose.
- Page only reachable through the test's setup (login, fixtures, data): run the test paused and attach: `PLAYWRIGHT_HTML_OPEN=never npx playwright test <file> -g "<title>" --debug=cli` in the background, wait for "Debugging Instructions" and the session name, then `playwright-cli attach <session>`. Stop the background run when done.
- For expected values in assertions, take them from the snapshot (text, values, aria snapshot), not from the app's source code.
Keep this to the few locators that need it.

## 4. Optional checks (ask first; they run tests)

- **Flake check** for new or changed tests:
  `PLAYWRIGHT_HTML_OPEN=never npx playwright test <files> --repeat-each=10 --reporter=line` (or `--only-changed=origin/main`). Add `--fail-on-flaky-tests` if retries are on. Any failure in 10 runs is a flake: report it with the error.
- **Can it fail?** For a test whose assertions look weak: temporarily invert the key assertion (`toBeVisible` → `toBeHidden`) or route the relevant API to an error (`page.route('**/api/x', r => r.fulfill({ status: 500 }))`). Run it; it must fail with a clear message. **Revert the change** and say what you found.
- Always use `--reporter=line` (or `dot`) and `PLAYWRIGHT_HTML_OPEN=never` so output stays small and no report window opens.
- **Failing test found during review?** Report it. If the user wants it fixed, use the playwright-cli skill's heal workflow (debug with `--debug=cli` + attach). Never "fix" by adding waits, retries or `test.fixme` without the user's agreement.

## 5. Report

Lead with Blocking. One row per finding; batch Minor items per file.

```
## Playwright test review — <scope>
Lint: <n errors, n warnings> (eslint-plugin-playwright)   Flake check: <not run | 10/10 passed | 3/10 failed>

| Severity | Location | Finding | Fix |
|---|---|---|---|
| Blocking | orders.spec.ts:42 | `expect(await row.isVisible()).toBe(true)` checks once, no retry | `await expect(row).toBeVisible()` |
| Major | orders.spec.ts:31 | `.mat-mdc-select-trigger` selector | `page.getByRole('combobox', { name: 'Status' })` |
| Angular | orders.spec.ts:35 | option located inside component; it renders in the CDK overlay | `page.getByRole('option', { name: 'Shipped' })` |

Minor (orders.spec.ts): title "test 2" → "filters orders by status"; duplicated login in 3 tests → fixture.

Summary: 1 blocking, 2 major, 1 angular, 2 minor. Biggest risk: <one line>.
```

Then ask: "Apply the Blocking and Major fixes?" On yes: edit, re-run lint and the affected tests (`--reporter=line`), and report the result.

## Don't

- Don't add retries, longer timeouts or `force` to make a test pass.
- Don't change application code; report app issues (missing labels/roles) as findings.
- Don't rewrite tests wholesale or convert to page objects unasked.
- Don't run the whole suite with `--repeat-each` unless asked.
- Don't update screenshot baselines (`--update-snapshots`).
