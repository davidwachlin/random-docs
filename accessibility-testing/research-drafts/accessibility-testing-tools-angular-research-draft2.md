# Stack seven layers to test Angular accessibility

The best accessibility setup for an Angular 20 app built with Claude Code uses free, local, open-source engines and keeps AI agents in an advisory role. Use **angular-eslint's `templateAccessibility` preset** for linting, **axe-core** inside component tests and Storybook, and **`@axe-core/playwright`** in e2e specs. Add a committed axe script that runs through **`@playwright/cli`'s `run-code`** so agents can scan on demand. Use **Lighthouse CI with filesystem output** only for a score dashboard. Finish with **Accessibility Insights for Web** and real screen readers for the work automation cannot do. For Claude Code, use existing assets instead of building new ones. Copy GitHub's awesome-copilot `a11y.instructions.md`, which has an Angular section, into the repo as a path-scoped rule. Add a short Angular rule of your own for CDK and Angular 20 specifics. Optionally install the Community-Access Angular knowledge-base skill. For on-demand agent scans, use the committed axe script with `playwright-cli`. No custom skill is needed. **Deque's official `axe-accessibility` plugin** has the best agent workflow, but it depends on Deque's proprietary Axe MCP Server and a Deque account, so it is not part of the recommended setup. Consider it only if security approves Deque as a processor. Automation limits matter for planning. axe found about **57% of issues by volume** in Deque's 2021 data, and the best tool found only **30–40% of barrier types** in the 2017 GOV.UK test. Most WCAG 2.2 additions still need human judgment. The app is internal and health-related, so the main data-egress risks are Lighthouse CI's public report storage, Deque's cloud products, GitHub's AI scanner with Copilot assignment, and the LLM itself. Each one sends page content or results off the machine and needs explicit approval and synthetic test data.

## Automation catches the frequent half, so plan the manual half from day one

There are two coverage numbers, and they answer different questions. Deque's 2021 study covered more than 2,000 first-time audits, nearly 300,000 issues, and found that **axe-core identified 57.38% of issues by volume** ([Deque](https://www.deque.com/automated-accessibility-coverage-report/)). Seven success criteria made up over 80% of the issues recorded, led by page language, contrast, bypass blocks, non-text content, and name/role/value ([Deque](https://www.deque.com/fr/automated-accessibility-coverage-report/)). That is why axe in CI is worth running: it catches the high-frequency defects cheaply. The 2017 GOV.UK test answers a different question. GDS planted 143 barriers and ran 10 tools against them. **All 10 tools missed 29% of the barriers**, and the best tool found 37–41% ([GOV.UK](https://accessibility.blog.gov.uk/2017/02/24/what-we-found-when-we-tested-tools-on-the-worlds-least-accessible-webpage/)). That is why a clean axe run cannot support a conformance claim. Both studies are old, and no independent 2024–2026 replication exists. Recent field data is no better. The **WebAIM Million 2026** found detectable WCAG failures on 95.9% of home pages. Pages that used ARIA averaged 59.1 errors against 42 for pages without it, and 22% of `role="menu"` implementations introduced barriers. WebAIM partly blames "automated or AI-assisted coding practices" ([WebAIM](https://webaim.org/projects/million/)). This app is built with an AI coding agent, so that last finding is a direct warning. Complex Angular widgets such as menus, grids and trees are where both ARIA errors and manual-only criteria concentrate.

WCAG 2.2 makes the gap wider. Deque said in 2022 that **`target-size` would likely be the only WCAG 2.2 rule added to axe-core**, and that rule is **off by default** ([Deque](https://www.deque.com/blog/axe-core-4-5-first-wcag-2-2-support-and-more/)). A secondary analysis of axe-core 4.13.0 reports it is still disabled by an `enabled: false` flag ([adacompliancepros](https://www.adacompliancepros.com/blog/axe-core-rule-taxonomy)). Check the rule's state in your installed axe version and enable it explicitly. Focus Not Obscured (2.4.11), Dragging Movements (2.5.7), Consistent Help (3.2.6), Redundant Entry (3.3.7), Accessible Authentication (3.3.8), focus order, and error suggestion all need judgment. Reflow, text spacing, and target size can be measured but still need a person to confirm loss of content or exceptions. There is no authoritative per-criterion automatability table, so that classification is a synthesis. The practical rule: every layer below catches a different slice, and the manual layer is planned work, not an afterthought.

The regulatory dates set the floor and the timeline. The DOJ Title II rule adopted **WCAG 2.1 AA**. An April 20, 2026 interim final rule moved compliance to **April 26, 2027** for public entities serving 50,000 or more people and **April 26, 2028** for smaller entities and special districts ([Federal Register](https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web)). For HHS Section 504 web accessibility, a Federal Register interim final rule of **May 11, 2026** moved compliance to **May 11, 2027 for recipients with 15 or more employees** and **May 10, 2028 for recipients with fewer than 15**. Secondary sources that still cite May 2026 and May 2027 are out of date. ([Federal Register](https://www.federalregister.gov/documents/2026/05/11/2026-09266/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web)) Which obligation applies to an internal tool depends on the employer. Section 508 (WCAG 2.0 AA) covers federal agencies, Section 504 or Title II (WCAG 2.1 AA) covers recipients and public entities, and ADA Title I covers employment and so tools employees use. Targeting **WCAG 2.2 AA** covers the 2.1 AA legal floor and matches the current ITI VPAT 2.5Rev WCAG edition ([Level Access](https://www.levelaccess.com/blog/vpats-and-acrs-what-you-need-to-know/)).

## Lint and component tests catch template mistakes before a browser opens

The static layer is **angular-eslint**. It supports only ESLint 9 flat config, and its major version must match Angular's. On Angular 20, install `angular-eslint@20`, not the current 22.8.0 ([angular-eslint README](https://raw.githubusercontent.com/angular-eslint/angular-eslint/main/README.md); [npm](https://www.npmjs.com/package/angular-eslint)). The `templateAccessibility` preset contains exactly **11 rules**: `alt-text`, `click-events-have-key-events`, `elements-content`, `interactive-supports-focus`, `label-has-associated-control`, `mouse-events-have-key-events`, `no-autofocus`, `no-distracting-elements`, `role-has-required-aria`, `table-scope` and `valid-aria` ([plugin README](https://raw.githubusercontent.com/angular-eslint/angular-eslint/main/packages/eslint-plugin-template/README.md)). **None of them is in `templateRecommended`**, so you must add the preset explicitly. Only three rules autofix, so most findings need hand fixes ([eslint-plugin-template README](https://cdn.jsdelivr.net/npm/@angular-eslint/eslint-plugin-template@21.3.1/README.md)). Three useful rules sit outside the preset and need separate enabling: `button-has-type`, `no-positive-tabindex` and `prefer-ngsrc`. Lint cannot see runtime values. It misses bound `[attr.aria-label]` results, projected `<ng-content>`, and labels rendered by design-system components unless you configure `labelComponents` and `controlComponents`. For stylesheets, use the maintained fork **`@double-great/stylelint-a11y`** (3.8.3, November 2026). The original `stylelint-a11y` has not been published since 2020 ([npm](https://www.npmjs.com/package/@double-great/stylelint-a11y)).

```bash
ng add angular-eslint@20
npm i -D @double-great/stylelint-a11y
```

```js
// eslint.config.js
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');
module.exports = tseslint.config(
  { files: ['**/*.ts'], extends: [...angular.configs.tsRecommended], processor: angular.processInlineTemplates },
  { files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended, ...angular.configs.templateAccessibility],
    rules: {
      '@angular-eslint/template/button-has-type': 'error',
      '@angular-eslint/template/no-positive-tabindex': 'error',
    } },
);
```

The component layer depends on the test runner, and Angular 20 sits at an awkward point. Angular 20 shipped the Vitest-based `@angular/build:unit-test` builder as **experimental, with no SemVer guarantees** ([angular-cli #30130](https://github.com/angular/angular-cli/pull/30130)). It became stable and the default only in v21. The CLI's own Jest and Web Test Runner builders were deprecated in v21 and **removed in v22** ([angular-cli #31617](https://github.com/angular/angular-cli/pull/31617/files%22); [release notes](https://newreleases.io/project/npm/@schematics/angular/release/22.0.0)). The runner matters for accessibility because **jsdom cannot check colour contrast**. jest-axe turns that rule off under JSDOM ([jest-axe](https://cdn.jsdelivr.net/npm/jest-axe@10.0.0/README.md)), and axe reports contrast as "incomplete" rather than as a failure ([dev.to](https://dev.to/jangwook_kim_e31e7291ad98/why-color-contrast-disappears-when-you-put-axe-core-in-ci-2ak8)). A team still on **Karma + Jasmine** already runs in a real browser, so calling `axe.run(fixture.nativeElement)` directly gets contrast for free. A team moving to Vitest should enable **browser mode** (`npm i -D @vitest/browser-playwright`, `"browsers": ["chromium"]`) to keep contrast ([angular.dev](https://angular.dev/guide/testing/migrating-to-vitest)). With jsdom, use `jest-axe` or `vi-axe`; the author of `vi-axe` says `vitest-axe` "seems to be unmaintained" ([vi-axe](https://github.com/dhshah/vi-axe)). Avoid the experimental CLI Jest builder for new work; `@angular-builders/jest` is the community alternative.

**Angular Testing Library 18.x** pairs with Angular 20 ([testing-library.com](https://testing-library.com/docs/angular-testing-library/version-compatibility)). Its `getByRole('button', { name: 'Save' })` queries are a cheap accessibility assertion, because they fail when an element lacks the right role or accessible name. If the team writes **component harnesses** for its own components with `@angular/cdk/testing`, the same harness can drive a component in both unit and e2e tests ([angular.dev](https://angular.dev/guide/testing/using-component-harnesses)). For custom widgets, **`@guidepup/virtual-screen-reader`** simulates announcements following ACCNAME 1.2 and WAI-ARIA 1.2 in Jest or Vitest. It is fast and runs on Linux, but its authors say it should "not replace but augment" real screen-reader testing ([guidepup](https://github.com/guidepup/virtual-screen-reader)). Build custom widgets on **`@angular/cdk/a11y`**: key managers, `cdkTrapFocus`, `LiveAnnouncer`, `FocusMonitor`, and the `forced-colors` high-contrast mixin ([angular/components](https://raw.githubusercontent.com/angular/components/main/src/cdk/a11y/a11y.md)). The newer **`@angular/aria`** headless pattern directives became stable in v22, but they are **not available on Angular 20** ([angular.dev v22](https://angular.dev/events/v22)).

If the team uses Storybook, `@storybook/addon-a11y` runs axe per story in a real browser. Setting `parameters.a11y.test: 'error'` fails CI ([Storybook](https://storybook.js.org/docs/writing-tests/accessibility-testing.md)). On Angular 20 you must use the **Webpack `@storybook/angular`** framework with the Storybook test-runner. The Vite framework with Vitest-addon gating requires Angular 21 ([Storybook angular-vite](https://storybook.js.org/docs/get-started/frameworks/angular-vite.md)).

## Playwright and the Playwright CLI do the runtime heavy lifting

**`@axe-core/playwright` 4.14.1** (24 November 2026, MPL-2.0) is the default runtime engine. It is current with axe-core, it is the integration the official Playwright docs use, and it runs entirely on the runner ([npm](https://www.npmjs.com/package/@axe-core/playwright); [Playwright docs](https://playwright.dev/docs/accessibility-testing)). The alternatives are weaker. `axe-playwright` has not been released since September 2025. `axe-html-reporter` has not been released since September 2024. `playwright-axe` does not exist on npm. **`@axe-core/watcher` uploads results to Deque's cloud (`axe.deque.com` by default)**, needs a paid or trial API key, and Deque's own docs label it "Not for use with personal data" ([Deque docs](https://docs.deque.com/devtools-for-web/4/en/wa-js-playwright-test)). Rule it out for a health app. Put a shared fixture in the repo that includes the WCAG 2.2 tag, attaches full JSON to the HTML report, and handles known issues with **fingerprint snapshots** (`{rule, targets}`) rather than snapshots of the full violations array, which the Playwright docs call fragile ([Playwright docs](https://playwright.dev/docs/accessibility-testing)).

```bash
npm i -D @playwright/test @axe-core/playwright axe-core && npx playwright install chromium
```

```ts
// e2e/axe-test.ts
import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
export const test = base.extend<{ makeAxeBuilder: () => AxeBuilder }>({
  makeAxeBuilder: async ({ page }, use) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // avoid mid-animation contrast noise
    await use(() => new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('.cdk-focus-trap-anchor'));                 // known CDK noise, small element
  },
});
export { expect };

// usage: open the dialog first, then scan the overlay container
// await page.getByRole('button', { name: 'Edit' }).click();
// await expect(page.getByRole('dialog')).toBeVisible();
// const r = await makeAxeBuilder().include('.cdk-overlay-container').analyze();
// await testInfo.attach('axe', { body: JSON.stringify(r, null, 2), contentType: 'application/json' });
// expect(r.violations).toEqual([]);
```

Angular adds specific traps. Anything built on the CDK overlay (`@angular/cdk/overlay`, `@angular/cdk/dialog`, `@angular/cdk/menu`) renders into **`.cdk-overlay-container` at the end of `<body>`**. If the app uses none of these, skip this point. A scan scoped to a component host misses them, so scan the whole document or include the overlay container after the overlay is visible. Practitioners scanning public Angular apps report an `aria-hidden-focus` finding on `cdk-focus-trap-anchor` "on every Angular app that uses the CDK focus trap". That is framework noise, which is why the fixture excludes it ([Level Up Coding](https://levelup.gitconnected.com/scanning-public-angular-apps-with-axe-and-naming-the-component-behind-each-finding-20d6c86944ea)). axe only sees rendered rows in `cdk-virtual-scroll-viewport`, so scroll and rescan, and check `aria-setsize` and `aria-posinset` by hand. Wait on web-first assertions such as `toBeVisible` before `analyze()`. The docs warn that axe "might not find all elements" otherwise.

Playwright 1.65.1 no longer ships a `page.accessibility` API. Its built-in accessibility features are **ARIA snapshots** (`toMatchAriaSnapshot`, `locator.ariaSnapshot()`), role locators, and `emulateMedia` options for `reducedMotion`, `forcedColors`, `colorScheme` and `contrast` ([Playwright ARIA snapshots](https://playwright.dev/docs/aria-snapshots)). ARIA snapshots and axe complement each other. A YAML snapshot locks in the intended roles, names and expanded or selected states of your custom components, while axe finds rule violations. The semi-manual criteria can be partly scripted with standard APIs: a Tab-walk that records `document.activeElement` for focus order and traps; 320px viewport width checks for reflow (1.4.10); injected text-spacing CSS plus overflow detection (1.4.12); bounding-box target-size geometry (2.5.8); and `forcedColors: 'active'` screenshots. No maintained library packages these checks. The community `kinti/a11y-toolkit` advertises most of them but is unvetted ([README](https://raw.githubusercontent.com/kinti/a11y-toolkit/main/README.md)). These scripts produce evidence for a human to judge. They do not produce pass or fail verdicts.

For agents, **`@playwright/cli` 0.1.25** (Apache-2.0) is the right driver, but it has **no built-in accessibility audit command**. Its `snapshot` command emits the accessibility tree as YAML, which is a cheap semantic review but not a rule check ([playwright-cli SKILL.md](https://github.com/microsoft/playwright-cli/blob/main/skills/playwright-cli/SKILL.md)). axe can be injected through `run-code`, and the research verified this hands-on with axe-core 4.14.1. `run-code` forbids `require` and Node modules, but `page.addScriptTag({ path })` still works because the Playwright host reads the file. Running with `--raw` returns one compact JSON line grouped by rule, which costs far fewer tokens than full axe output. Pages must be served over HTTP, because `file:` URLs are blocked. Strict-CSP pages are untested. Commit the script so every agent run uses the same tags.

```bash
npm i -D @playwright/cli axe-core
playwright-cli open http://localhost:4200/patients   # interact first, e.g. open a dialog
playwright-cli --raw run-code --filename=scripts/axe-scan.js
```

```js
// scripts/axe-scan.js  (absolute path to axe.min.js; relative paths untested)
async page => {
  await page.addScriptTag({ path: '/ABS/PATH/node_modules/axe-core/axe.min.js' });
  return await page.evaluate(async () => {
    const r = await axe.run(document, { runOnly: { type: 'tag',
      values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } });
    return { violations: r.violations.length, incomplete: r.incomplete.length,
      rules: r.violations.map(v => ({ id: v.id, impact: v.impact, count: v.nodes.length,
        targets: v.nodes.slice(0, 5).map(n => n.target.join(' ')), help: v.help })) };
  });
}
```

**Keep Lighthouse out of Playwright.** Lighthouse 13.6.0 bundles axe-core 4.14.0. Its accessibility category has 76 audits, 58 of them weighted, so it **adds a score but no detection beyond axe** ([npm](https://www.npmjs.com/package/lighthouse); [Chrome docs](https://developer.chrome.com/docs/lighthouse/accessibility/scoring)). `playwright-lighthouse` 4.0.0 has not been released since January 2024, and its compatibility table stops at Lighthouse 11 ([GitHub](https://github.com/abhinaba-ghosh/playwright-lighthouse)). It also audits a cold load in a new page, not the post-interaction state. Lighthouse user flows officially accept only a Puppeteer page ([Lighthouse docs](https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md)). If stakeholders want a score trend, run **Lighthouse CI** or **Unlighthouse** as a separate job, and remember that a score of 100 is not WCAG conformance.

## CI gates should run locally, on Node 22, and never publish reports

Almost every current scanner has moved to **Node 22 or later**: `@axe-core/cli` 4.14.1 needs at least 22.12, pa11y 10 and pa11y-ci 5 need ^22.13 or 24 and later, `@lhci/cli` 0.16.1 needs at least 22.19, and Unlighthouse 0.20.0 needs at least 22.18. A Node 20 CI baseline has to move up, or pin older majors such as pa11y-ci 4.x ([npm @axe-core/cli](https://www.npmjs.com/package/@axe-core/cli); [npm pa11y-ci](https://www.npmjs.com/package/pa11y-ci); [npm @lhci/cli](https://www.npmjs.com/package/@lhci/cli)). The table below compares the CI candidates.

| Tool (public source) | Install / use | Role in pipeline | Data egress |
|---|---|---|---|
| angular-eslint `templateAccessibility` ([npm](https://www.npmjs.com/package/angular-eslint)) | `ng add angular-eslint@20`; `npx ng lint` | PR gate, fastest | None |
| `@axe-core/playwright` ([npm](https://www.npmjs.com/package/@axe-core/playwright)) | fixture above; `npx playwright test` | Primary PR gate on key routes and states | None |
| pa11y-ci 5 ([README](https://raw.githubusercontent.com/pa11y/pa11y-ci/main/README.md)) | `npm i -D pa11y-ci`; `.pa11yci` config; `--threshold`, `--json` | Optional URL sweep, axe + HTML_CodeSniffer runners | None |
| Lighthouse CI ([docs](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md)) | `npx @lhci/cli autorun --upload.target=filesystem` | Score trend; `categories:accessibility` `minScore` | **Default public storage uploads to Google Cloud, "available to anyone with the link"**. Use `filesystem` or a self-hosted server |
| `treosh/lighthouse-ci-action@v12` ([README](https://raw.githubusercontent.com/treosh/lighthouse-ci-action/main/README.md)) | `uses:`; set `uploadArtifacts: true` | Same as LHCI | Leave `temporaryPublicStorage` off |
| IBM `accessibility-checker` ([npm](https://npmjs.com/package/accessibility-checker)) | `npm i -D accessibility-checker`; `npx achecker` | Only engine with built-in baselines (rule + XPath) | Rule archives fetched from IBM; confirm page data stays local |
| `axe-sarif-converter` + `upload-sarif` ([README](https://cdn.jsdelivr.net/npm/axe-sarif-converter@3.0.0/README.md)) | `npx axe-sarif-converter --input-files axe.json --output-file a11y.sarif` | PR annotations in code scanning | Stays in GitHub; private repos likely need Advanced Security licensing (unverified) |
| `github/accessibility-scanner@v3` ([repo](https://github.com/github/accessibility-scanner)) | `uses:`; fine-grained PAT required | Scheduled scans that file issues | **Files issues, can assign Copilot, stores screenshots on a `gh-cache` branch**, and needs URLs reachable from the runner. Data sent to Copilot is undocumented |
| Deque axe DevTools CLI / Linter / Developer Hub ([pricing](https://deque.com/?p=37102)) | Commercial licence | Enterprise option | Developer Hub sends results to Deque |

Baselines are the weak spot. axe has no built-in baseline, pa11y-ci thresholds count issues without identifying them, and LHCI asserts scores. The cleanest gate is a **zero-new-violations rule using Playwright fingerprint snapshots** committed per route. Expect some churn when Angular templates change selectors. Use JSON for agents, HTML for humans, and SARIF for annotations. The Playwright HTML report, with axe JSON attached, already serves the human view without any third-party upload. One caveat on the workflow below: the `webServer` approach is standard Playwright practice but was not tested against this app.

```yaml
# .github/workflows/a11y.yml
name: a11y
on: [pull_request]
jobs:
  a11y:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npx ng lint
      - run: npx playwright install --with-deps chromium
      - run: npx playwright test --grep @a11y   # playwright.config webServer runs `ng serve`
      - run: npx @lhci/cli@0.16.x autorun --upload.target=filesystem --upload.outputDir=./lhci
        continue-on-error: true                 # score trend only, not a gate
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: a11y-reports, path: "playwright-report\nlhci" }
```

## Claude Code assets: existing pieces cover it, no custom skill needed

Only a few public agent assets do more than restate WCAG, and only three know Angular. The table rates the main ones for this stack.

| Asset (public source) | Install | Angular-aware | Verdict |
|---|---|---|---|
| awesome-copilot `a11y.instructions.md`, MIT ([GitHub](https://github.com/github/awesome-copilot/blob/main/instructions/a11y.instructions.md)) | Copy into `.claude/rules/` with attribution (below) | Yes (NG1–NG4) | **Use.** Best single source: 38+ anti-patterns, each with a severity, a regex detection hint, a WCAG 2.2 reference and a fix |
| awesome-copilot `accessibility-runtime-tester.agent.md`, MIT ([GitHub](https://github.com/github/awesome-copilot/blob/main/agents/accessibility-runtime-tester.agent.md)) | Copy to `.claude/agents/` and swap its Chrome DevTools MCP calls for `playwright-cli` | Partly | **Optional.** Keyboard- and focus-first runtime testing with a good finding format |
| Community-Access `accessibility-agents` v7.1.0, MIT ([GitHub](https://github.com/Community-Access/accessibility-agents)) | Install only the `kb-framework-accessibility` skill: `npx skills add Community-Access/accessibility-agents --skill kb-framework-accessibility --agent claude-code` (single-skill install untested) | Yes | **Optional.** Current Angular 20 notes. Don't install the whole pack (113 skills, edit-blocking hooks, a bundled MCP server) |
| testdino `playwright-skill` `core` pack, MIT ([GitHub](https://github.com/testdino-hq/playwright-skill/blob/main/core/accessibility.md)) | `npx skills add testdino-hq/playwright-skill/core --agent claude-code` | No | **Optional reference.** Its `accessibility.md` covers axe fixtures, keyboard and focus-trap tests. Install only the `core` pack: the full repo also ships a skill named `playwright-cli`, which collides with Microsoft's |
| Currents `playwright-best-practices-skill` accessibility module ([GitHub](https://github.com/currents-dev/playwright-best-practices-skill/blob/main/playwright-best-practices/testing-patterns/accessibility.md)) | Reference only | No | Source of the `makeAxeBuilder` fixture pattern used above |
| addyosmani `web-quality-skills` `accessibility`, MIT ([GitHub](https://github.com/addyosmani/web-quality-skills/blob/main/skills/accessibility/SKILL.md)) | `npx skills add addyosmani/web-quality-skills --skill accessibility --agent claude-code` | No | Optional. Good WCAG 2.2 coverage and "100 is not conformance" framing; overlaps the awesome-copilot rule |
| Anthropic `design` plugin `accessibility-review`, Apache-2.0 ([GitHub](https://github.com/anthropics/knowledge-work-plugins/blob/main/design/skills/accessibility-review/SKILL.md)) | — | No | Skip. Checklist only, WCAG 2.1, and it cites 44×44 (AAA) instead of 2.5.8's 24×24 |
| Deque `axe-accessibility` plugin v0.3.2, MIT, "Anthropic verified" ([claude.com](https://claude.com/plugins/axe-accessibility); [GitHub](https://github.com/dequelabs/axe-accessibility)) | `/plugin install axe-accessibility`; needs `npx -y axe-mcp-server@1.6.0` (Node ≥22.19) or Docker, plus a Deque API key or OAuth | No | **Not by default.** Best loop design, but the MCP server is proprietary, needs a Deque account, and paid `remediate` sends issues to Deque |
| wshobson `accessibility-compliance`, VoltAgent `accessibility-tester` | — | No | Skip. Puppeteer and Jest, generic personas, no concrete commands |

**The recommended setup is four existing or small pieces:**

1. **awesome-copilot's instructions as a rule.** Copy `a11y.instructions.md` to `.claude/rules/a11y.md` and replace its Copilot `applyTo` front matter with Claude Code's `paths` list, so it loads only when Claude reads or edits templates ([Claude Code docs](https://code.claude.com/docs/en/memory)). Keep the MIT attribution. Deleting its React and Vue sections cuts its size; that's trimming, not authoring.
   ```markdown
   ---
   paths:
     - "src/**/*.html"
     - "src/**/*.component.ts"
   ---
   <!-- Source: github/awesome-copilot instructions/a11y.instructions.md (MIT) -->
   ```
2. **A short Angular rule** (`.claude/rules/a11y-angular.md`, about 15 lines, below) for what the shared assets miss: Angular 20 binding details, CDK overlays and virtual scrolling, and how to run an on-demand scan.
3. **On-demand scans with the committed `scripts/axe-scan.js`** (section above). When asked to check a page, Claude opens it with `playwright-cli`, gets the page into the state to check, runs the script, fixes what it can, and re-runs. This reproduces the free part of Deque's scan → triage → fix → rescan loop locally.
4. **Optional:** the Community-Access `kb-framework-accessibility` skill, and the awesome-copilot runtime-tester agent ported to `playwright-cli`.

```markdown
---
paths:
  - "src/**/*.html"
  - "src/**/*.component.ts"
  - "e2e/**/*.ts"
---
# Angular 20 accessibility notes (this repo)
- Bind ARIA with `[attr.aria-label]`, `[attr.aria-describedby]` etc. (plain `[aria-label]` needs Angular 20.2+).
- `@for` always gets a stable `track` (an id, not `$index`) so re-renders don't drop focus.
- Announce async results and route changes with CDK `LiveAnnouncer`; under OnPush, trigger change detection after updating a live region.
- Custom widgets: build keyboard support with CDK `ListKeyManager`/`ActiveDescendantKeyManager`, `cdkTrapFocus` for modal content, `FocusMonitor` for focus styles.
- `cdk-virtual-scroll-viewport`: only rendered rows exist. Items need `aria-setsize`/`aria-posinset`, and the active item must stay rendered before moving focus or `aria-activedescendant`.
- CDK overlays (dialog, menu, overlay) render in `.cdk-overlay-container` at the end of `<body>`: scan the page, not the component. `aria-hidden-focus` on `cdk-focus-trap-anchor` is known noise.
- To check a page: `playwright-cli open <url>`, get it into the state to check, then `playwright-cli --raw run-code --filename=scripts/axe-scan.js`. Fix, re-run, at most 3 rounds, then report what's left.
- Findings from you are candidates: tie each to axe output, lint output or a reproducible step. Never claim WCAG conformance.
- Run `npx ng lint` on changed templates before calling a change done.
```

**Deque plugin, if security approves it.** Its `mcp-audit` skill has the best workflow found. It runs analyze, then triages: AI "advanced" findings need confirmation, "needs review" findings go to a human, and best-practice findings never block. It then batches up to 25 issues into `remediate`, fixes, rescans, and stops after five rounds ([mcp-audit SKILL.md](https://github.com/dequelabs/axe-accessibility/blob/main/skills/mcp-audit/SKILL.md)). Deque announced a **free plan on 16 November 2026** with unlimited `analyze` scans using standard axe-core rules. Remediation guidance, AI Advanced Rules and guided tests remain paid, and Deque puts coverage at "up to 57%" free against "up to 80%" paid ([Deque](https://www.deque.com/?p=65643)). The free tier adds little over the local axe script and needs an external account. The paid tier's extra coverage is the only reason to consider it, and that sends issues to Deque.

**Lint hook (optional, untested design).** No public Claude Code hook lints edited Angular templates; Community-Access's `guard.mjs` edit gate is the only mature accessibility hook and is heavier than needed ([hooks.md](https://github.com/Community-Access/accessibility-agents/blob/main/docs/reference/hooks.md)). A lighter pattern is a `PostToolUse` hook on `Edit|Write` that lints the edited template and returns errors to Claude with exit code 2.

Project file `.claude/settings.json`:

```json
{ "hooks": { "PostToolUse": [ { "matcher": "Edit|Write|MultiEdit",
  "hooks": [ { "type": "command", "command": "node .claude/hooks/a11y-lint.mjs" } ] } ] } }
```

```js
// .claude/hooks/a11y-lint.mjs: lint only edited Angular templates, exit 2 feeds errors back
import { execFileSync } from 'node:child_process';
const input = JSON.parse(await new Response(process.stdin).text());
const f = input.tool_input?.file_path ?? '';
if (!/\.(html|component\.ts)$/.test(f)) process.exit(0);
try { execFileSync('npx', ['eslint', f], { stdio: 'pipe' }); }
catch (e) { process.stderr.write(String(e.stdout)); process.exit(2); }
```

Treat agent output as **candidate findings**. Peer-reviewed studies show LLM auditors find some issues that rule engines miss, but they score **0–59% accuracy on samples designed to pass** ([Springer 2024](https://link.springer.com/10.1007/s10209-024-01108-z)). In one benchmark, GPT-4o-Vision **invented colour values** during contrast checks ([arXiv 2509.18965](https://arxiv.org/pdf/2509.18965)). Ground every agent finding in tool output such as axe JSON, Tab-walk logs or snapshots. Compute contrast instead of asking the model for it. Have a human check a sample of the passes the agent claims. Never let an agent mark a criterion "Supports" in an ACR. Every Claude Code run sends the DOM, snapshots and screenshots it reads to the model provider. Run against **synthetic patient data only**, and only under the organization's approved enterprise agreement.

## Humans and real screen readers close the last third

The free tool for guided manual testing is **Accessibility Insights for Web** from Microsoft. Its FastPass runs axe-based automated checks plus an assisted Tab stops test in under five minutes. Quick Assess covers the top 10 WCAG 2.2 AA criteria in about 30 minutes, and the full Assessment is a guided 24-test WCAG 2.2 AA process ([FastPass](https://accessibilityinsights.io/docs/web/getstarted/fastpass/); [DfE](https://accessibility.education.gov.uk/knowledge-hub/tools-testing/tools/accessibility-insights)). It is also the safest extension for health data. **Telemetry is opt-in and excludes URLs, page content and result snippets** ([FAQ](https://accessibilityinsights.io/docs/web/reference/faq/)). Install it from the Chrome or Edge web store. The UK DWP runs three browser plugins because each "will find slightly different things" ([DWP](https://accessibility-manual.dwp.gov.uk/best-practice/manual-accessibility-testing)). WAVE and ARC Toolkit are the usual second and third choices. This research did not check their egress, so confirm each vendor's privacy terms, and do not use WAVE's online service, which receives URLs. axe DevTools Pro requires a Deque account.

For screen readers, **Guidepup** (MIT) drives real VoiceOver on macOS and NVDA on Windows. It has a Playwright integration (`@guidepup/playwright`) and a GitHub Action (`guidepup/setup-action`, or `npx @guidepup/setup --ci`) ([guidepup](https://GitHub.com/guidepup/guidepup)). It does not support JAWS. NVDA support in the Playwright package was once marked "coming soon", so check its current status. Run a small nightly suite on `macos-latest` for two or three critical flows. Use loose `contains` assertions, because announcements vary by version. Self-hosted corporate runners may block the OS permission changes Guidepup needs, so check with IT. BrowserStack's screen-reader automation is a cloud alternative that would send app content to BrowserStack ([BrowserStack](https://www.browserstack.com/docs/accessibility/screen-reader-launcher/screen-reader-automation-overview)). Before each release, a person should do NVDA with Chrome or Firefox and JAWS with Chrome passes over the sampled flows. For audit documentation, **WCAG-EM 2.0**, published as a W3C Group Note on 23 July 2026, defines five steps: scope, explore, sample, evaluate and report ([W3C](https://www.w3.org/TR/2026/NOTE-wcag-em-2-20260723/)). Use its free Report Tool to record results per criterion over representative Angular states such as open dialogs, error forms, and empty and loaded tables. Convert those results to the **VPAT 2.5Rev WCAG edition** when someone asks for an ACR ([Section508.gov](https://www.section508.gov/sell/how-to-create-acr-with-vpat/)).

| Layer | Tooling | When | Catches |
|---|---|---|---|
| 1. Lint | angular-eslint a11y preset + 3 extra rules, `@double-great/stylelint-a11y`, PostToolUse hook | Every edit, every PR | Missing alt/labels, invalid ARIA, click-without-key |
| 2. Component | Karma or Vitest browser mode + axe, ATL `getByRole`, CDK component harnesses, virtual screen reader, Storybook addon-a11y | Every PR | Widget names, roles and states, contrast in a real browser |
| 3. E2E scan | `@axe-core/playwright` fixture, ARIA snapshots, overlay-aware scans | Every PR | Rendered-DOM rule violations, semantic regressions |
| 4. Semi-automated | Playwright Tab-walk, reflow, text-spacing, target-size, forced-colors scripts | Nightly | Evidence for human judgment |
| 5. CI gate | GitHub Actions, fingerprint baselines, LHCI filesystem trend, optional SARIF | Every PR / nightly | New violations block merges |
| 6. Agent-assisted | awesome-copilot rule + Angular rule, `playwright-cli` axe script, optional Community-Access skill and runtime-tester agent (Deque plugin only if approved) | On demand | Candidate findings tied to code |
| 7. Manual / AT | Accessibility Insights Assessment, NVDA/JAWS/VoiceOver, Guidepup nightly, WCAG-EM 2.0 → VPAT | Per release | Judgment criteria, real AT behaviour, conformance |

## Conclusion

Free tools cover the automatable part of accessibility testing well, so tooling is not the bottleneck. Two things limit the setup. One is the Angular 20 version window. It rules out `@angular/aria` and Vitest-addon Storybook, and it makes the component-test runner the choice that decides whether contrast gets checked at all. The other is governance. Every product that offers "more coverage" does so by sending page content or findings off the machine: Deque's paid rules and remediation, GitHub's scanner with Copilot, LHCI public storage, and the coding agent itself. For a health app, the defensible choice is to keep every gate local and deterministic. Use AI agents to speed up fixing, not to judge conformance, and spend the savings on human screen-reader passes, which no current tool replaces.

The rise in errors that WebAIM links to AI-assisted coding should change how the agent is configured, not just how its output is tested. Put the Angular anti-pattern rules into the rule files the agent loads while it writes templates, and gate edits with the lint hook. Those two steps stop the most frequent defects at the source, before axe has to catch them. Three items should be revisited in 2027. First, check whether Deque's free MCP tier documents local-only processing. Second, upgrading to Angular 21 or 22 would make Vitest browser mode stable and add stable `@angular/aria`. Third, check whether DOJ and HHS finalize or move their interim compliance dates again.
