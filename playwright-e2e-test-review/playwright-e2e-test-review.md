# Reviewing Playwright e2e tests against best practices (Claude Code + playwright-cli)

**For:** an Angular 20 app whose Playwright e2e tests are written and run with Claude Code (VS Code extension), using **playwright-cli and its skill, not the Playwright MCP server**.
**Researched:** November 30, 2026, against Playwright 1.65, eslint-plugin-playwright 2.12.2, and the current playwright-cli skill.

---

## TL;DR

There's no single ready-made skill that fits well, but the parts exist. Use three layers:

| Layer | What | Why |
|---|---|---|
| 1. **Lint** (deterministic, free) | `eslint-plugin-playwright` + one type-aware rule (Appendix C) | Catches the mechanical problems (waits, `force`, non-retrying checks, conditionals, `test.only`, raw CSS) before any AI review. |
| 2. **Review skill** | **`playwright-test-review`** (Appendix A): a project skill assembled from the best public material, plus Angular/CDK checks and playwright-cli integration | Judges what lint can't: does the test prove the requirement, will it flake, is the locator right for Angular Material/CDK. Reports by severity with file:line and fixes. |
| 3. **Writing rule** | `.claude/rules/playwright-tests.md` (Appendix B), adapted from awesome-copilot | Loads only when Claude touches test files, so new tests are written right in the first place. |

The **playwright-cli skill** (microsoft/playwright-cli) covers the rest: test generation, locator generation and healing failing tests. Its current version has CLI equivalents of Playwright's MCP-based test agents (section 4). Keep it up to date; no MCP needed.

**Was this in earlier research?** No. Earlier docs in this series only used Playwright for Figma visual/style checks. Running the lint from this doc against those scripts found a `networkidle` wait. That's fixed in the Figma doc (revision 3.1).

---

## 1. Layer 1: lint with eslint-plugin-playwright

`eslint-plugin-playwright` (playwright-community, v2.12.2, 67 rules) is the standard. Its recommended config already errors on:
- `missing-playwright-await`
- `no-focused-test`
- `no-networkidle`
- `no-wait-for-navigation`
- `prefer-web-first-assertions`
- `no-standalone-expect`
- `valid-expect`
- `valid-title`

It warns on:
- `no-wait-for-timeout`
- `no-force-option`
- `no-conditional-in-test`
- `no-conditional-expect`
- `expect-expect`
- `no-skipped-test`
- `no-wait-for-selector`
- `no-element-handle`
- `prefer-locator`
- and others

Appendix C raises the important warnings to errors and turns on useful rules that are off by default:
- `no-raw-locators` (CSS/XPath)
- `no-nth-methods`
- `require-annotation-reason`
- `no-commented-out-tests`

**Gap found in testing:** an unawaited action (`page.getByRole('button').click()` with no `await`) is **not** caught by `missing-playwright-await`, which covers assertions and steps. The type-aware rule `@typescript-eslint/no-floating-promises` catches it, so Appendix C adds it for `e2e/**`. It needs a tsconfig that includes the e2e files.

**Tested** on a deliberately bad spec. Lint flagged:
- `force`
- `waitForTimeout`
- the non-retrying `isVisible()` check
- the conditional with its conditional `expect`
- raw CSS locators
- the unawaited click

It did **not** flag the hard-coded `http://localhost:4200` URL or the weak test title. Those are for the review skill.

Also add `--forbid-only` to the CI test command.

```bash
npm i -D eslint-plugin-playwright typescript-eslint
npx eslint e2e
```

---

## 2. Layer 2: the review skill

### 2.1 What exists (compared)

| Skill | Review workflow | Angular | Works with playwright-cli | Size / quality | Verdict |
|---|---|---|---|---|---|
| **testdino-hq/playwright-skill**, `qa/test-review.md` (MIT, ~416★, updated Nov 25 2026, verified on Playwright 1.65) | **Best content found.** Severity checklist built around "can it pass when the feature is broken?", plus "prove it can fail", a flake check with `--repeat-each`, lint setup, and a comment format | Separate `core/angular.md` (1,086 lines) | No (uses its own playwright-cli pack) | 144 lines, but it links to `../core/*` guides, so installing the `qa` pack alone leaves broken links | **Adapted** into Appendix A (checklist structure and can-it-fail / flake steps) |
| **alirezarezvani/claude-skills**, `playwright-pro/skills/pw-review` (MIT, updated Nov 30 2026) | Clean workflow: gather context, 20 anti-patterns (critical/warning/info), 1–10 score per file, report, offer fixes | No | No | 99 + 182 lines; a few opinionated items (tests > 50 lines, "no visual tests" as an issue); can spawn sub-agents per file (token-heavy) | Good ready-made **alternative** if you don't want a custom skill: `npx skills add alirezarezvani/claude-skills --skill pw-review --agent claude-code` |
| **currents-dev/playwright-best-practices-skill** (MIT, ~419★, updated Nov 8 2026) | None: a reference library (61 files) that mentions review as a use case | `frameworks/angular.md` (530 lines: Material, CDK overlay, zone, signals) | No | Broad description, so it triggers on most Playwright work | Reference only (section 5) |
| meriley/claude-code-skills `playwright-reviewing` | Review workflow (greps + severity) | No | No | ~7 installs, 5★; the repository wasn't publicly cloneable when checked | Skip |
| tessl-indexed "playwright-best-practices" copies (NeverSight, mrclrchtr, others) | Writing guidance, not review | Varies | Varies | Copies of each other; low installs | Skip |

None of them knew about Angular Material/CDK pitfalls in a review, or used playwright-cli to check suggested locators. That's why Appendix A is a small custom skill built from the testdino checklist (credited) rather than an install.

### 2.2 What `playwright-test-review` does (Appendix A)

1. **Scope:** changed specs vs. `origin/main` by default, or the paths given; reads `playwright.config.ts` once.
2. **Lint first** and reports lint findings as-is, so the review time goes to what lint can't see.
3. **Checklist:**
   - **Blocking:** passes while broken (no outcome assertion, non-retrying checks, missing `await`, conditional assertions, swallowed errors, `force`, `test.only`, unexplained skips, test re-implementing app logic).
   - **Major:** flaky or brittle (timeouts, `networkidle`, `waitForSelector`, CSS and Angular-internal selectors, unexplained `.first()/.nth()`, shared data, order dependence, hard-coded URLs or credentials, `page.evaluate` into Angular internals).
   - **Angular/CDK:** overlays in the CDK container, `mat-select` isn't a native select, `cdk-virtual-scroll-viewport` only renders visible rows, no "wait for Angular to settle", Material animations, `getByLabel` for `mat-form-field`, validation messages by text.
   - **Minor:** titles, one behavior per test, duplicated setup, missing negative paths, `toMatchAriaSnapshot` for region structure.
4. **Checks suggested locators on the real page with playwright-cli:**
   - `snapshot` + `generate-locator <ref>`, or
   - for pages behind test setup, `npx playwright test --debug=cli` + `playwright-cli attach`.

   Suggested fixes are real locators, not guesses.
5. **Optional, asks first:** flake check (`--repeat-each=10`, `--fail-on-flaky-tests`) and "can it fail?" (invert the key assertion or route the API to an error, run, then revert).
6. **Report** by severity with file:line, finding and fix. Then it offers to apply the Blocking/Major fixes and re-runs lint and the tests.
7. **Won't:** add retries, timeouts or `force` to pass; edit app code; mass-rewrite; update screenshot baselines.

Example report:
```
## Playwright test review — changed specs (3 files)
Lint: 2 errors, 5 warnings   Flake check: not run

| Severity | Location | Finding | Fix |
|---|---|---|---|
| Blocking | orders.spec.ts:42 | `expect(await row.isVisible()).toBe(true)` checks once, no retry | `await expect(row).toBeVisible()` |
| Major | orders.spec.ts:31 | `.mat-mdc-select-trigger` selector | `page.getByRole('combobox', { name: 'Status' })` |
| Angular | orders.spec.ts:35 | option located inside the component; it renders in the CDK overlay | `page.getByRole('option', { name: 'Shipped' })` |
```

Use it: "review the e2e tests I changed", "review e2e/orders.spec.ts", or `/playwright-test-review e2e/orders`.

---

## 3. Layer 3: a writing rule that loads only for test files (Appendix B)

Claude Code supports path-scoped rules in `.claude/rules/*.md`: a `paths:` list in the frontmatter, and the rule loads only when Claude reads or edits a matching file. Appendix B adapts awesome-copilot's `playwright-typescript.instructions.md`, a Copilot instruction file with an `applyTo` glob, into that format:
- locator priority, web-first assertions, `test.step`, `describe`/`beforeEach`, title conventions, `toMatchAriaSnapshot`, a quality checklist;
- plus the Angular/CDK points;
- plus "get locators from `playwright-cli snapshot`/`generate-locator`, don't guess".

One awesome-copilot line was **not** carried over: "avoid `toBeVisible()` unless testing visibility". As written, that steers people away from the most common correct assertion.

---

## 4. What was pulled from awesome-copilot and Claude Playwright plugins (no MCP)

| Source | What it is | Taken | Left |
|---|---|---|---|
| github/awesome-copilot `instructions/playwright-typescript.instructions.md` (MIT) | Copilot path-scoped writing guidance | Locator/assertion/structure rules and checklist → Appendix B | The `toBeVisible` advice above; the movie-app example |
| awesome-copilot `agents/playwright-tester.agent.md`, `skills/playwright-generate-test`, `playwright-explore-website` | Copilot agent/skills that drive **Playwright MCP** | The idea "explore the page and read the snapshot before writing locators" → Appendix A step 3 and Appendix B, done with playwright-cli | Everything MCP-specific |
| Claude official marketplace `playwright` plugin (anthropics/claude-plugins-official) | Only a `.mcp.json` that starts `@playwright/mcp` | Nothing. There are no skills or prompts in it | — |
| Playwright's own test agents (`npx playwright init-agents --loop=claude`) | Planner / generator / healer subagents wired to a `playwright-test` MCP server | Healer principles: fix one failure at a time and re-run; update locators to the current page; regex for dynamic text; never `networkidle`. These are reflected in Appendix A/B | The MCP server; the healer's non-interactive "mark it `test.fixme` and move on" rule, which conflicts with review (an unexplained fixme is a Blocking finding) |
| **microsoft/playwright-cli skill** (the CLI skill this setup uses) | Its `references/test-generation.md` covers **plan → generate → heal** through the CLI: `npx playwright test --debug=cli` runs paused, `playwright-cli attach <session>` drives it, every action prints the Playwright code, and `generate-locator` gives exact locators | Used directly by Appendix A (locator checks, heal on request) | — |

**Keep playwright-cli current** so it has these references:
```bash
npm i -g @playwright/cli@latest
playwright-cli install --skills
```
`--debug=cli` also needs a recent `@playwright/test` (1.65 has `--debug [mode]`).

---

## 5. Optional: a reference skill for writing tests

Only if you want deep reference material on demand. Pick **one**, because both have broad descriptions that load on most Playwright work and cost context:
- **testdino `core` pack** (50 guides, verified on 1.65, includes `angular.md`, `common-pitfalls.md`, `flaky-tests.md`): `npx skills add testdino-hq/playwright-skill/core --agent claude-code`.
  ⚠️ **Don't install the whole testdino repo.** It contains its own skill named `playwright-cli`, which collides with Microsoft's playwright-cli skill. Install only the packs you want.
- **currents-dev `playwright-best-practices`** (61 files, includes `frameworks/angular.md`): `npx skills add https://github.com/currents-dev/playwright-best-practices-skill --agent claude-code`.

The review skill and rule don't depend on either.

---

## 6. Install (work machine, in the Angular repo)

```bash
# 1. Lint
npm i -D eslint-plugin-playwright typescript-eslint
#    merge Appendix C into eslint.config.js; make sure a tsconfig includes e2e/**

# 2. Review skill and writing rule
mkdir -p .claude/skills/playwright-test-review .claude/rules
#    Appendix A -> .claude/skills/playwright-test-review/SKILL.md
#    Appendix B -> .claude/rules/playwright-tests.md   (adjust the paths globs to your testDir)

# 3. Keep playwright-cli current (provides generate-locator and --debug=cli attach)
npm i -g @playwright/cli@latest && playwright-cli install --skills

# 4. CI
#    add --forbid-only to the e2e command; run `npx eslint e2e` in the lint job
```
Commit `.claude/skills/playwright-test-review/` and `.claude/rules/playwright-tests.md` so the team shares them.

---

## Sources

- testdino-hq/playwright-skill (MIT): https://github.com/testdino-hq/playwright-skill (`qa/test-review.md`, `core/angular.md`)
- alirezarezvani/claude-skills `pw-review` (MIT): https://github.com/alirezarezvani/claude-skills/tree/main/engineering-team/playwright-pro/skills/pw-review
- currents-dev/playwright-best-practices-skill (MIT): https://github.com/currents-dev/playwright-best-practices-skill
- meriley `playwright-reviewing`: https://skills.sh/meriley/claude-code-skills/playwright-reviewing
- eslint-plugin-playwright: https://github.com/playwright-community/eslint-plugin-playwright · https://www.npmjs.com/package/eslint-plugin-playwright
- typescript-eslint `no-floating-promises`: https://typescript-eslint.io/rules/no-floating-promises/
- github/awesome-copilot (MIT): https://github.com/github/awesome-copilot (`instructions/playwright-typescript.instructions.md`, `agents/playwright-tester.agent.md`, `skills/playwright-*`)
- anthropics/claude-plugins-official `external_plugins/playwright`: https://github.com/anthropics/claude-plugins-official
- microsoft/playwright-cli skill and references: https://github.com/microsoft/playwright-cli (`skills/playwright-cli/references/test-generation.md`, `playwright-tests.md`)
- Playwright test agents: https://playwright.dev/docs/test-agents
- Claude Code path-scoped rules: https://code.claude.com/docs/en/memory

---

## Appendix A: `.claude/skills/playwright-test-review/SKILL.md`

```markdown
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
```

## Appendix B: `.claude/rules/playwright-tests.md`

```markdown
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
```

## Appendix C: ESLint config (merge into `eslint.config.js`)

```js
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
```
