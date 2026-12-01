# Accessibility testing: implementation TODO (Angular 20 + Claude Code + playwright-cli)

**What this is:** the step-by-step setup. Each step says what to install, where it comes from, which files to add, and how to check it worked. Why each piece was chosen is in the companion **accessibility-research-decisions** doc (decision numbers D1–D11 are referenced below).
**Tested:** every file in the appendices was run against a sample Angular 20.3 + CDK 20.2 app on December 1, 2026. The tools were angular-eslint 20.7, axe-core 4.14.1, `@axe-core/playwright` 4.14.1, `@playwright/test` 1.65 and `@playwright/cli` 0.1.25. Not tested: the GitHub Actions workflow on GitHub itself (its steps were run locally in CI mode), and the hook inside a live Claude Code session (the script was tested with the documented hook input).
**Assumes:** Node 22+, the app's dev server on `http://localhost:4200` (`npm start` / `ng serve`), no Angular Material.

---

## Overview

| Phase | Result | Effort |
|---|---|---|
| 1. Lint | Template accessibility errors fail `ng lint` | 15 min |
| 2. Claude Code setup | `a11y-check` skill, Angular rule, lint-on-edit hook | 30 min |
| 3. Playwright axe tests | Pages and dialogs scanned in e2e tests; only new violations fail | 1 h + per page |
| 4. CI | Lint + axe tests on every PR | 30 min |
| 5. Manual and screen-reader checks | Planned human checks for what tools can't judge | Ongoing |
| 6. Optional | Component tests, score trend, screen-reader automation | Later |

---

## Phase 1: Lint templates (D2)

- [ ] **Add angular-eslint, version matched to Angular.** Source: [angular-eslint](https://github.com/angular-eslint/angular-eslint) (npm `angular-eslint`).
  ```bash
  ng add angular-eslint@20 --skip-confirmation
  ```
  If the repo already has ESLint, check `package.json` instead: `angular-eslint` must be `20.x` for Angular 20, and the config must be ESLint 9 "flat config" (`eslint.config.js`).
- [ ] **Confirm the accessibility preset is in `eslint.config.js`.** `ng add` puts it there; older configs may not have it. In the `**/*.html` block, `extends` must include `...angular.configs.templateAccessibility`.
- [ ] **Turn on two extra rules** that aren't in the preset (Appendix A shows the block):
  ```js
  rules: {
    "@angular-eslint/template/button-has-type": "error",
    "@angular-eslint/template/no-positive-tabindex": "error",
  },
  ```
- [ ] **Verify:** `npx ng lint`. In the test app a `(click)` on a `div` produced:
  ```
  11:3  error  click must be accompanied by either keyup, keydown or keypress event for accessibility  @angular-eslint/template/click-events-have-key-events
  11:3  error  Elements with interaction handlers must be focusable                                    @angular-eslint/template/interactive-supports-focus
  ```
- [ ] **Fix or record existing errors.** If there are many, start with these rules as `"warn"` and switch to `"error"` once the count is zero.

## Phase 2: Claude Code setup (D5, D6)

Everything here lives in the repo, so the whole team gets it.

- [ ] **Add the dev dependencies the scripts use.** Sources: [`@playwright/cli`](https://github.com/microsoft/playwright-cli) (Microsoft) and [`axe-core`](https://github.com/dequelabs/axe-core) (Deque, MPL-2.0).
  ```bash
  npm i -D @playwright/cli axe-core
  ```
  A pinned local copy keeps every developer and agent on the same versions. If playwright-cli is also installed globally, `playwright-cli …` and `npx playwright-cli …` both work. **Always open the browser from the repo root**, because the axe script loads `node_modules/axe-core/axe.min.js` by a path relative to the repo root.
- [ ] **Add the `a11y-check` skill.** Create these files from the appendices:

  | File | Appendix |
  |---|---|
  | `.claude/skills/a11y-check/SKILL.md` | B |
  | `.claude/skills/a11y-check/scripts/axe-scan.js` | C1 |
  | `.claude/skills/a11y-check/scripts/focus-walk.js` | C2 |
  | `.claude/skills/a11y-check/scripts/virtual-scroll.js` | C3 |
  | `.claude/skills/a11y-check/scripts/text-spacing.js` | C4 |
  | `.claude/skills/a11y-check/scripts/reflow.js` | C5 |
  | `.claude/skills/a11y-check/scripts/contrast.mjs` | C6 |
- [ ] **Download the reference file the skill uses** (GitHub awesome-copilot, MIT, unchanged):
  ```bash
  mkdir -p .claude/skills/a11y-check/references
  curl -sfL https://raw.githubusercontent.com/github/awesome-copilot/main/instructions/a11y.instructions.md \
    -o .claude/skills/a11y-check/references/a11y-patterns.md
  ```
  Re-run this occasionally to pick up updates.
- [ ] **Add the Angular rule** `.claude/rules/a11y-angular.md` (Appendix D). It loads only when Claude reads or edits templates, components or their styles. Adjust the `paths` globs if code isn't under `src/`.
- [ ] **Add the lint-on-edit hook:** `.claude/hooks/a11y-lint.mjs` (Appendix E) and `.claude/settings.json` (Appendix F). If `.claude/settings.json` already exists, merge the `hooks` block into it. After Claude edits a template or component, the hook lints that file; errors are shown to Claude so it fixes them straight away.
- [ ] **Restart Claude Code** (or start a new session) so it picks up the skill, rule and hook.
- [ ] **Verify the scripts:** with the dev server running, from the repo root:
  ```bash
  npx playwright-cli open http://localhost:4200
  npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/axe-scan.js
  npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/focus-walk.js
  node .claude/skills/a11y-check/scripts/contrast.mjs "#767676" "#ffffff"
  ```
  Each prints one line of JSON. Example axe output from the test app, shortened:
  ```json
  {"violations":[{"rule":"color-contrast","impact":"serious","wcag":["wcag143"],"count":1,
    "nodes":[{"selector":"p","component":"app-orders","contrast":{"fg":"#aaaaaa","bg":"#ffffff","ratio":2.32,"required":4.5}}]}]}
  ```
- [ ] **Verify the hook:** ask Claude to make a small template edit that adds `(click)` to a `div`. It should report the lint errors and fix them in the same turn. To test the script directly:
  ```bash
  echo "{\"tool_input\":{\"file_path\":\"$PWD/src/app/app.html\"}}" | node .claude/hooks/a11y-lint.mjs; echo "exit=$?"
  ```
  Exit 2 with lint output means errors were found; 0 means clean.
- [ ] **Verify the skill:** in Claude Code, ask: *"Check the orders page for accessibility problems, including with the archive dialog open."* Expect a report with **Fixed / Open / Needs human review / Not covered** sections, where every row cites tool output (Appendix B, section 5).

## Phase 3: axe in Playwright tests (D3, D4)

- [ ] **Install** (skip `@playwright/test` if it's already a dev dependency). Sources: [Playwright](https://playwright.dev/docs/accessibility-testing), [`@axe-core/playwright`](https://www.npmjs.com/package/@axe-core/playwright).
  ```bash
  npm i -D @playwright/test @axe-core/playwright
  npx playwright install chromium
  ```
- [ ] **Add the shared fixture** `e2e/axe.fixture.ts` (Appendix G). It provides two helpers to every test:
  - `makeAxeBuilder()`: WCAG 2.0–2.2 A/AA tags with `target-size` on.
  - `expectNoNewA11yViolations(name)`: scans, attaches the full axe JSON to the HTML report, and fails only on violations not in `e2e/a11y-baseline/<name>.json`.
- [ ] **Add a spec per important page and state.** Appendix H is the pattern: wait for real content before scanning, and open dialogs and menus first. CDK overlays render at the end of `<body>`, so scan the whole page or `.include('.cdk-overlay-container')`. Tag the tests `@a11y`.
- [ ] **Merge the `webServer` setting into `playwright.config.ts`** (Appendix I) so tests start `ng serve` when no server is running.
- [ ] **Record the starting baseline** (accepts today's violations so the gate only blocks new ones):
  ```bash
  A11Y_UPDATE_BASELINE=1 npx playwright test --grep @a11y
  git add e2e/a11y-baseline
  ```
- [ ] **Verify the gate.** Run `npx playwright test --grep @a11y`; it should pass. Then temporarily add `<img src="x.png">` to a scanned template and run it again. It should fail with:
  ```
  New accessibility violations (rule | selector)...
  +   "image-alt | img",
  ```
  When someone fixes a baseline item, the test passes and adds an `a11y-fixed` note telling them to delete that line from the baseline file.
- [ ] **Plan to shrink the baseline.** Treat it as a to-do list: create tickets from it and delete lines as fixes land.

## Phase 4: CI (D4, D9)

- [ ] **Add `.github/workflows/a11y.yml`** (Appendix J). It runs on Node 22: `npm ci` → `ng lint` → install Chromium → `playwright test --grep @a11y` → upload the HTML report (with axe JSON) as an artifact.
- [ ] **If the repo already has a Playwright CI job,** add `--grep @a11y` tests to it instead of a second job, and make sure that job uses Node 22.
- [ ] **Add `--forbid-only`** to the CI test command so a stray `test.only` can't skip the suite.
- [ ] **Make the job required** in branch protection once it's stable.
- [ ] **Verify:** open a PR that adds an `<img>` without `alt` to a scanned page; the job should fail with the `image-alt` line. Download the `a11y-report` artifact and open `index.html` to see the attached axe JSON.

## Phase 5: Manual and screen-reader checks (D10)

- [ ] **Install Accessibility Insights for Web** (Microsoft, free) from the Chrome Web Store or Edge Add-ons. Telemetry is off unless you opt in. Docs: <https://accessibilityinsights.io/docs/web/overview/>.
- [ ] **On PRs that change UI:** run **FastPass** (about 5 minutes: automated checks plus the Tab-stops test) on the changed screens.
- [ ] **Before releases:** run **Quick Assess** (top 10 WCAG 2.2 AA checks, about 30 minutes) on new or heavily changed screens, and a **screen-reader pass** of the main flows: NVDA + Chrome on Windows (free from <https://www.nvaccess.org/>), and VoiceOver + Safari on macOS (built in, Cmd+F5).
- [ ] **For each screen-reader pass, check:** headings and landmarks make sense; every control's name and state are announced; dialogs announce their title and trap focus; virtual lists announce position ("12 of 1,000"); async results and errors are announced.
- [ ] **Record results** with the W3C WCAG-EM Report Tool (<https://www.w3.org/WAI/eval/report-tool/>) if a formal audit or VPAT is needed.

## Phase 6: Optional, later

- [ ] **Component-level axe tests:** only with a runner that uses a real browser (Karma, or Vitest browser mode after upgrading to Angular 21+). jsdom can't check contrast. Not tested here.
- [ ] **Lighthouse score trend:** `npx @lhci/cli@0.16.x autorun --upload.target=filesystem` as a separate, non-blocking job. **Never** use the default public upload. Not tested here.
- [ ] **Screen-reader automation** for 2–3 critical flows with [Guidepup](https://github.com/guidepup/guidepup) on a macOS runner. Not tested here.
- [ ] **Deque `axe-accessibility` plugin:** only if security approves Deque (see the decision record, F7/F8).

---

## Daily use

| When | Do |
|---|---|
| Writing templates | Nothing extra: the Angular rule loads automatically and the hook lints each edit |
| Finished a UI change | Ask Claude: *"Run an accessibility check on `<route>`, including `<dialog/state>`."* |
| Before a PR | `npx ng lint && npx playwright test --grep @a11y`; FastPass on changed screens |
| Choosing a colour | `node .claude/skills/a11y-check/scripts/contrast.mjs <fg> <bg>` |
| Before a release | Quick Assess + screen-reader pass on main flows |

---

## Appendix A: `eslint.config.js` (template block)

```js
// @ts-check
const eslint = require("@eslint/js");
const tseslint = require("typescript-eslint");
const angular = require("angular-eslint");

module.exports = tseslint.config(
  {
    files: ["**/*.ts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      "@angular-eslint/directive-selector": [
        "error",
        {
          type: "attribute",
          prefix: "app",
          style: "camelCase",
        },
      ],
      "@angular-eslint/component-selector": [
        "error",
        {
          type: "element",
          prefix: "app",
          style: "kebab-case",
        },
      ],
    },
  },
  {
    files: ["**/*.html"],
    extends: [
      ...angular.configs.templateRecommended,
      ...angular.configs.templateAccessibility,
    ],
    rules: {
      "@angular-eslint/template/button-has-type": "error",
      "@angular-eslint/template/no-positive-tabindex": "error",
    },
  }
);
```

## Appendix B: `.claude/skills/a11y-check/SKILL.md`

````markdown
---
name: a11y-check
description: Check an Angular page, component, dialog or flow for accessibility problems using axe-core and scripted keyboard, text-spacing, reflow and virtual-scroll checks run through playwright-cli, then fix or report each finding with evidence. Use when asked to check, audit, test or fix accessibility (a11y, WCAG, keyboard, focus, contrast, screen reader issues) in the running app, or after changing templates that affect interaction.
---

# Accessibility check (playwright-cli + axe-core)

Every finding you report must come from a tool output in this procedure. You are collecting evidence and fixing what it shows, not judging conformance.

Scripts are in `.claude/skills/a11y-check/scripts/`. Run every command from the repo root (the axe script loads `node_modules/axe-core/axe.min.js` by relative path).

## 1. Get the page into the state to check

1. Make sure the dev server answers: `curl -sf http://localhost:4200 > /dev/null || echo "start it: npm start"`. If it isn't running, start it in the background and wait.
2. `npx playwright-cli open http://localhost:4200/<route>`. If login is needed, use `npx playwright-cli state-load <file>` with a saved auth state, or ask the user.
3. Put the UI into the state the user asked about: open the dialog, expand the row, submit the invalid form, and so on, using `playwright-cli click/fill/press`. Write down the commands; they become the reproduction steps.

## 2. Run the checks

| Script | Checks | WCAG | Run when |
|---|---|---|---|
| `axe-scan.js` | axe-core rules (WCAG 2.0–2.2 A/AA tags, target-size on) | many, incl. 1.4.3, 2.5.8, 4.1.2 | Always, in every UI state you check |
| `focus-walk.js` | Tab order, focus indicator, focus obscured, weak accessible names (placeholder/title only), clickable elements that aren't keyboard-focusable | 2.1.1, 2.4.3, 2.4.7, 2.4.11, 2.5.3, 3.3.2 | Always; again with each dialog open |
| `virtual-scroll.js` | `cdk-virtual-scroll-viewport` role/name, `aria-setsize`/`aria-posinset`, item keyboard model | 1.3.1, 4.1.2, 2.1.1 | When the page has a virtual list |
| `text-spacing.js` | Text clipped when the 1.4.12 spacing values are applied | 1.4.12 | Pages with fixed-height cards, chips, buttons. Reload the page afterwards |
| `reflow.js` | Horizontal scrolling and elements wider than 320 CSS px | 1.4.10 | Layout pages; tables may legitimately scroll |
| `contrast.mjs` | Contrast ratio of two colours | 1.4.3, 1.4.11 | Before proposing any colour change |

```bash
npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/axe-scan.js
npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/focus-walk.js
npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/virtual-scroll.js
npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/text-spacing.js && npx playwright-cli reload
npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/reflow.js
node .claude/skills/a11y-check/scripts/contrast.mjs "#767676" "#ffffff"
```

Each prints one JSON object. Every item has a `selector` and the nearest Angular `component` (custom-element tag).

## 3. Evidence rules (apply to every finding)

1. **No evidence, no finding.** A finding must cite one of: an axe `rule` + `selector`; a field from a script's output (quote it); an ESLint error (`npx ng lint` or `npx eslint <file>`); or a reproduction made of the playwright-cli commands you ran plus what you observed in `playwright-cli snapshot`.
2. **Never estimate colours or contrast.** Quote axe's measured `contrast` (`fg`, `bg`, `ratio`, `required`). Before proposing a new colour, run `contrast.mjs` with the new pair and quote its output. If axe lists contrast under `needsReview` (gradients, images, pseudo-elements), report it as "needs human review". Don't guess a ratio.
3. **Names and roles come from the browser, not the source.** Quote `focus-walk.js` (`name`, `nameFrom`) or `npx playwright-cli snapshot`. Don't infer an accessible name from reading the template.
4. **Don't predict screen-reader speech.** Write "needs screen-reader check (NVDA/VoiceOver)" instead of describing what a screen reader would announce.
5. **`needsReview` is neither pass nor fail.** List those items separately for a person. Known noise to drop from the list: `aria-hidden-focus` on `.cdk-focus-trap-anchor` (CDK focus-trap sentinels).
6. **Never say the page "is accessible" or "WCAG compliant".** Say which checks ran, in which UI states, and what they found. Automated checks cover only part of WCAG.
7. **Judgment calls are labelled as such.** For example, a 700px data table that scrolls horizontally at 320px may be allowed under 1.4.10. Report it as "possible exception: data table, confirm with design".

## 4. Find the source and fix

1. Find the component's files from the `component` field: `grep -rl "selector: 'app-orders'" src/app` gives the `.ts` file; its `templateUrl`/`styleUrl` (or inline template) has the element. Match the `selector`'s class or the quoted text/HTML.
2. Look up the matching pattern in `references/a11y-patterns.md` (grep the anti-pattern code or keyword: `K5` focus outline, `F6` placeholder as label, `NG1` click on div, `V1` contrast, `V4` reflow) and in `.claude/rules/a11y-angular.md`.
3. Make the smallest fix: native element over ARIA; `[attr.aria-*]` bindings; CDK `Dialog`/`FocusTrap`/`LiveAnnouncer`/`ListKeyManager` for behaviour; CSS that grows instead of clipping (`min-height` instead of `height`).
4. **Re-run the script that produced the finding** and quote the before/after values. Then run `npx ng lint` on the changed template. At most 3 fix rounds; then report what's left.

## 5. Report

```markdown
## Accessibility check: <route>, states: <default, archive dialog open, ...>
Checks run: axe-core 4.14.1 (wcag2a…wcag22aa + target-size), focus-walk, text-spacing, reflow, virtual-scroll

### Fixed
| # | Issue | WCAG | Evidence (before → after) | Change |
|---|---|---|---|---|
| 1 | Low-contrast hint text | 1.4.3 | axe color-contrast `p.hint` @app-orders: ratio 2.32 (#aaaaaa on #ffffff), required 4.5 → axe passes; contrast.mjs "#767676" "#ffffff" = 4.54 | orders.component.css `.hint` color |

### Open (needs a decision or more work)
| # | Issue | WCAG | Evidence | Suggested fix |
|---|---|---|---|---|
| 2 | Focus indicator removed on Archive button | 2.4.7 | focus-walk stop 3 `button.no-outline` focusIndicator: false | Replace `outline: none` with a visible `:focus-visible` style |
| 3 | Filter input named only by placeholder | 3.3.2, 1.3.1 | focus-walk `input` nameFrom: "placeholder only" ("Filter by store") | Add `<label for>` or `aria-label` |

### Needs human review
- axe needsReview `label-content-name-mismatch` on `.icon-btn` (icon-only button). Check that the visible icon matches the name "Refresh".
- Needs screen-reader check: virtual list announces position ("12 of 1000") after scrolling.

### Not covered by these checks
Screen-reader announcements, cognitive/plain-language criteria, error handling flows, timing, motion, and anything in UI states not listed above.
```

## Don't

- Don't run checks against production or real patient data; use the local dev server with test data.
- Don't change unrelated code or restyle components beyond the fix.
- Don't suppress axe rules or lint rules to make findings disappear. If a finding is a false positive, report it with the evidence.
- Don't update `e2e/a11y-baseline/*.json` unless the user asks. That accepts current violations.
````

## Appendix C1: `.claude/skills/a11y-check/scripts/axe-scan.js`

```js
// axe-core scan of the current playwright-cli page. Run from the repo root:
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/axe-scan.js
// Output: one JSON object. Every violation node carries a CSS selector, the nearest Angular
// component host (custom element) to find the source template, and axe's own data
// (e.g. measured contrast ratios), so findings can be quoted as evidence, not guessed.
async page => {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });   // path is relative to the repo root
  return await page.evaluate(async () => {
    const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: TAGS },
      rules: { 'target-size': { enabled: true } },          // WCAG 2.2 2.5.8; off by default in axe
    });
    const host = sel => {
      let el = document.querySelector(sel);
      while (el && !(el.tagName.includes('-') && el.tagName !== 'CDK-VIRTUAL-SCROLL-VIEWPORT')) el = el.parentElement;
      return el ? el.tagName.toLowerCase() : null;
    };
    const node = n => {
      const sel = n.target.join(' ');
      const o = { selector: sel, component: host(n.target[n.target.length - 1]), html: n.html.slice(0, 120) };
      const d = (n.any[0] || n.all[0] || n.none[0] || {}).data;
      if (d && d.contrastRatio !== undefined) o.contrast = { fg: d.fgColor, bg: d.bgColor, ratio: d.contrastRatio, required: Number(String(d.expectedContrastRatio).replace(':1', '')) };
      if (n.failureSummary) o.why = n.failureSummary.split('\n').slice(1, 3).map(s => s.trim()).join(' ');
      return o;
    };
    const group = list => list.map(v => ({ rule: v.id, impact: v.impact, wcag: v.tags.filter(t => /^wcag\d{3,}$/.test(t)), help: v.help, count: v.nodes.length, nodes: v.nodes.slice(0, 8).map(node) }));
    return {
      url: location.href, axe: axe.version, tags: TAGS,
      violations: group(r.violations),
      needsReview: group(r.incomplete).map(({ rule, help, count, nodes }) => ({ rule, help, count, nodes: nodes.slice(0, 3) })),
      passed: r.passes.length,
    };
  });
}
```

## Appendix C2: `.claude/skills/a11y-check/scripts/focus-walk.js`

```js
// Keyboard walk: presses Tab from the top of the page and records every focus stop.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/focus-walk.js
// Evidence for WCAG 2.1.1 Keyboard, 2.4.3 Focus Order, 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured.
// Also lists elements that look clickable (cursor:pointer) but are not keyboard-focusable.
// It records facts; a person or the agent judges them against the design.
async page => {
  const MAX_STOPS = 60;
  // If a modal dialog is open, walk inside it (cycling there is correct modal behaviour).
  // Otherwise start from the top of the document without clicking anything.
  const scope = await page.evaluate(() => {
    const dlg = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')].pop();
    if (dlg) { const t = dlg.querySelector('[tabindex="0"].cdk-focus-trap-anchor') || dlg; t.focus(); return 'dialog'; }
    document.activeElement?.blur(); window.scrollTo(0, 0);
    const start = document.createElement('span'); start.tabIndex = -1; start.id = '__walk_start';
    document.body.prepend(start); start.focus(); start.remove(); return 'page';
  });
  const stops = [];
  for (let i = 0; i < MAX_STOPS; i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const sel = (e) => { if (e.id) return '#' + e.id; const c = [...e.classList].filter(x => !x.startsWith('ng-') && !x.startsWith('cdk-')).slice(0, 2); return e.tagName.toLowerCase() + (c.length ? '.' + c.join('.') : ''); };
      let h = el.parentElement; while (h && !(h.tagName.includes('-') && h.tagName !== 'CDK-VIRTUAL-SCROLL-VIEWPORT')) h = h.parentElement;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const indicator = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = document.elementFromPoint(cx, cy);
      const obscured = r.width > 0 && top !== null && top !== el && !el.contains(top);
      const lb = el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent;
      const [nameFrom, raw] = el.getAttribute('aria-label') ? ['aria-label', el.getAttribute('aria-label')] : lb ? ['aria-labelledby', lb]
        : el.labels?.length ? ['label', el.labels[0].textContent] : (el.textContent || '').trim() ? ['content', el.textContent]
        : el.getAttribute('placeholder') ? ['placeholder only', el.getAttribute('placeholder')] : el.getAttribute('title') ? ['title only', el.getAttribute('title')] : ['none', ''];
      const name = (raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      return { selector: sel(el), component: h?.tagName.toLowerCase() ?? null, role: el.getAttribute('role') || el.tagName.toLowerCase(), name, nameFrom,
               focusIndicator: indicator, obscuredBy: obscured ? sel(top) : null, inViewport: r.bottom > 0 && r.top < innerHeight };
    });
    if (!s) break;                                           // focus left the page content
    const prev = stops.findIndex(p => p.selector === s.selector && p.name === s.name);
    if (prev === 0) { if (scope === 'dialog') stops.push({ note: 'focus cycles inside the dialog (expected for a modal)' }); break; }
    if (prev > 0) { stops.push({ ...s, note: scope === 'page' ? 'possible focus trap: focus returned to an earlier stop' : 'focus cycles inside the dialog' }); break; }
    stops.push(s);
  }
  const mouseOnly = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => {
    const cs = getComputedStyle(e); if (cs.cursor !== 'pointer' || cs.visibility === 'hidden') return false;
    if (e.closest('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')) return false;
    return !e.parentElement || getComputedStyle(e.parentElement).cursor !== 'pointer';   // report the outermost one only
  }).slice(0, 20).map(e => ({ tag: e.tagName.toLowerCase(), cls: [...e.classList].filter(x => !x.startsWith('ng-')).join('.'), text: e.textContent.trim().slice(0, 50) })));
  return { scope, stops: stops.map((s, i) => ({ n: i + 1, ...s })),
           noFocusIndicator: stops.filter(s => s.selector && !s.focusIndicator).map(s => s.selector),
           obscured: stops.filter(s => s.obscuredBy).map(s => `${s.selector} under ${s.obscuredBy}`),
           weakNames: stops.filter(s => ['placeholder only', 'title only', 'none'].includes(s.nameFrom)).map(s => `${s.selector} (${s.nameFrom}: "${s.name}")`),
           mouseOnlyClickables: mouseOnly };
}
```

## Appendix C3: `.claude/skills/a11y-check/scripts/virtual-scroll.js`

```js
// Checks every cdk-virtual-scroll-viewport: container role/name, and whether rendered items expose
// their position in the full list (aria-setsize / aria-posinset), which screen readers need because
// only visible rows exist in the DOM. Also checks the viewport can be reached by keyboard.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/virtual-scroll.js
async page => page.evaluate(() => [...document.querySelectorAll('cdk-virtual-scroll-viewport')].map(vp => {
  let h = vp.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
  const items = [...vp.querySelectorAll('[role="option"],[role="row"],[role="treeitem"],[role="listitem"],li')];
  const first = items[0];
  return {
    component: h?.tagName.toLowerCase() ?? null,
    containerRole: vp.getAttribute('role'), containerName: vp.getAttribute('aria-label') || vp.getAttribute('aria-labelledby'),
    // Chrome makes scrollable containers focusable (scrolling only). Moving between items needs a roving
    // tabindex (one item with tabindex=0) or aria-activedescendant on the focused container.
    itemKeyboardModel: vp.getAttribute('aria-activedescendant') ? 'aria-activedescendant' : vp.querySelector('[tabindex="0"]') ? 'roving tabindex' : 'none',
    renderedItems: items.length,
    itemRole: first?.getAttribute('role') ?? null,
    hasSetsize: items.length > 0 && items.every(i => i.hasAttribute('aria-setsize')),
    hasPosinset: items.length > 0 && items.every(i => i.hasAttribute('aria-posinset')),
    sample: first ? { setsize: first.getAttribute('aria-setsize'), posinset: first.getAttribute('aria-posinset') } : null,
  };
}))
```

## Appendix C4: `.claude/skills/a11y-check/scripts/text-spacing.js`

```js
// WCAG 1.4.12 Text Spacing: applies the success criterion's spacing values, then lists elements
// whose text is now clipped (content larger than the box, and the box hides overflow).
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/text-spacing.js
// Reload the page afterwards to remove the injected style.
async page => {
  const before = await page.evaluate(() => document.querySelectorAll('*').length);
  await page.addStyleTag({ content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
                                     p { margin-bottom: 2em !important; }` });
  await page.waitForTimeout(100);   // let layout settle after the style change
  return await page.evaluate((before) => {
    const clips = v => ['hidden', 'clip'].includes(v);
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!el.textContent.trim() || el.closest('cdk-virtual-scroll-viewport')) continue;   // virtual lists scroll by design
      const cs = getComputedStyle(el);
      const clipsX = clips(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis';
      const clipsY = clips(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      if (!clipsX && !clipsY) continue;
      let h = el.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
      out.push({ selector: el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].filter(c => !c.startsWith('ng-') && !c.startsWith('cdk-')).join('.') : ''),
                 component: h?.tagName.toLowerCase() ?? null, clipped: clipsY ? 'vertical' : 'horizontal',
                 box: { w: el.clientWidth, h: el.clientHeight }, content: { w: el.scrollWidth, h: el.scrollHeight },
                 text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 70) });
    }
    return { criterion: '1.4.12', applied: 'line-height 1.5, letter 0.12em, word 0.16em, paragraph 2em', clipped: out.slice(0, 25), elementsChecked: before };
  }, before);
}
```

## Appendix C5: `.claude/skills/a11y-check/scripts/reflow.js`

```js
// WCAG 1.4.10 Reflow: sets the viewport to 320 CSS px wide (equal to 1280px at 400% zoom),
// reports horizontal scrolling and the elements wider than the viewport, then restores the size.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/reflow.js
// Data tables, maps and diagrams are allowed to scroll in two directions: judge those by hand.
async page => {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(200);
  const result = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > vw + 1 && !el.closest('[style*="overflow"]') && getComputedStyle(el.parentElement).overflowX === 'visible';
    });
    const outer = wide.filter(el => !wide.some(o => o !== el && o.contains(el)));   // outermost offenders only
    const list = outer.slice(0, 15).map(el => {
        let h = el.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
        return { selector: el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].filter(c => !c.startsWith('ng-') && !c.startsWith('cdk-')).join('.') : ''),
                 component: h?.tagName.toLowerCase() ?? null, width: Math.round(el.getBoundingClientRect().width),
                 isTable: el.tagName === 'TABLE' || !!el.closest('table') };
      });
    return { criterion: '1.4.10', viewport: vw, pageScrollsHorizontally: document.documentElement.scrollWidth > vw, scrollWidth: document.documentElement.scrollWidth, widerThanViewport: list };
  });
  if (original) await page.setViewportSize(original);
  return result;
}
```

## Appendix C6: `.claude/skills/a11y-check/scripts/contrast.mjs`

```js
#!/usr/bin/env node
// WCAG contrast ratio of two colours, to check a proposed fix before suggesting it.
//   node .claude/skills/a11y-check/scripts/contrast.mjs "#767676" "#ffffff"
//   node .claude/skills/a11y-check/scripts/contrast.mjs "rgb(0, 87, 184)" white --large
// Thresholds (AA): 4.5 normal text, 3 large text (>= 24px, or >= 18.66px bold) and UI components/graphics (1.4.11).
const names = { white: '#ffffff', black: '#000000' };
const parse = (s) => {
  s = names[s.toLowerCase()] ?? s.trim();
  let m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) { let h = m[1]; if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
  m = s.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (m) return m.slice(1, 4).map(Number);
  throw new Error(`Unrecognised colour: ${s} (use #rrggbb, #rgb or rgb(r, g, b); no transparency)`);
};
const lum = (rgb) => { const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const [fg, bg, flag] = process.argv.slice(2);
if (!fg || !bg) { console.error('usage: contrast.mjs <foreground> <background> [--large|--ui]'); process.exit(2); }
const [a, b] = [lum(parse(fg)), lum(parse(bg))];
const ratio = Math.floor(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;   // round down, like axe
const need = flag === '--large' || flag === '--ui' ? 3 : 4.5;
console.log(JSON.stringify({ foreground: fg, background: bg, ratio, required: need, passesAA: ratio >= need }));
```

## Appendix D: `.claude/rules/a11y-angular.md`

```markdown
---
paths:
  - "src/**/*.html"
  - "src/**/*.component.ts"
  - "src/**/*.component.css"
  - "src/**/*.component.scss"
---
# Accessibility rules for Angular templates (Angular 20, CDK, no Angular Material)

- Interactive things are native elements: `<button type="button">` for actions, `<a href>` for navigation. Never `(click)` on a `div`/`span` (lint: `click-events-have-key-events`, `interactive-supports-focus`).
- Every form control has a visible `<label for>` (or `aria-labelledby`). A placeholder is not a label. Icon-only buttons get `aria-label`.
- Bind ARIA with the `attr.` prefix: `[attr.aria-label]`, `[attr.aria-expanded]`, `[attr.aria-describedby]`. Plain `[aria-label]` only works from Angular 20.2.
- `@for` always tracks a stable id (`track item.id`, not `$index`) so re-rendering doesn't drop focus.
- Never remove focus outlines without a replacement: style `:focus-visible` instead of `outline: none`.
- Don't fix heights on boxes containing text (`height: 40px; overflow: hidden` clips text under WCAG 1.4.12). Use `min-height`, or clamp lines with a way to reveal the full text.
- Click/touch targets are at least 24×24 CSS px (WCAG 2.5.8).
- Colours: check every new text/background pair with `node .claude/skills/a11y-check/scripts/contrast.mjs <fg> <bg>` (4.5 normal text, 3 large text and UI parts). Don't estimate.
- Dialogs: use CDK `Dialog` (it traps and restores focus); pass `ariaLabelledBy` pointing at the dialog title.
- Async results and route changes are announced with CDK `LiveAnnouncer`. Under OnPush, trigger change detection after updating a live region.
- Virtual lists (`cdk-virtual-scroll-viewport`): items carry `[attr.aria-setsize]` (full length) and `[attr.aria-posinset]` (index + 1). Keyboard movement uses `ActiveDescendantKeyManager` or a roving tabindex, and the active item stays rendered before focus or `aria-activedescendant` moves to it.
- To check the running page, use the `a11y-check` skill. Don't claim a template "is accessible"; say what was checked.
```

## Appendix E: `.claude/hooks/a11y-lint.mjs`

```js
#!/usr/bin/env node
// Claude Code PostToolUse hook: after Claude edits an Angular template or component, run ESLint on
// that file. Lint errors are written to stderr with exit code 2, which Claude Code shows to Claude
// so it fixes them right away. Exit 0 (silent) for other files or a clean lint.
import { execFileSync } from 'node:child_process';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const file = JSON.parse(input || '{}').tool_input?.file_path ?? '';
if (!/\.(component\.)?html$|\.component\.ts$/.test(file)) process.exit(0);

try {
  execFileSync('npx', ['eslint', '--no-warn-ignored', file], { stdio: 'pipe', encoding: 'utf8' });
} catch (e) {
  if (e.status === 1 && e.stdout) {                 // 1 = lint errors found
    process.stderr.write(`Accessibility/lint errors in ${file} (fix before continuing):\n${e.stdout}`);
    process.exit(2);
  }
  process.stderr.write(`a11y-lint hook could not run ESLint: ${e.message}\n`);   // config problem: don't block
}
process.exit(0);
```

## Appendix F: `.claude/settings.json`

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "matcher": "Edit|Write|MultiEdit",
        "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/a11y-lint.mjs\"", "timeout": 60 } ]
      }
    ]
  }
}
```

## Appendix G: `e2e/axe.fixture.ts`

```ts
import { test as base, expect, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type AxeFixtures = {
  /** New AxeBuilder with the team's tags. Call .include()/.exclude() as needed, then .analyze(). */
  makeAxeBuilder: () => AxeBuilder;
  /** Scan, attach full results to the HTML report, and fail only on violations not in the baseline file. */
  expectNoNewA11yViolations: (name: string, builder?: AxeBuilder) => Promise<void>;
};

export const test = base.extend<AxeFixtures>({
  makeAxeBuilder: async ({ page }, use) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });       // no mid-animation colours
    await use(() => new AxeBuilder({ page }).withTags(WCAG_TAGS).options({ rules: { 'target-size': { enabled: true } } }));
  },
  expectNoNewA11yViolations: async ({ makeAxeBuilder }, use, testInfo) => {
    await use(async (name, builder) => {
      const results = await (builder ?? makeAxeBuilder()).analyze();
      await testInfo.attach(`axe-${name}.json`, { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
      // Fingerprint = rule + target selector. Stable across runs, unlike full HTML snippets.
      const found = results.violations.flatMap(v => v.nodes.map(n => `${v.id} | ${n.target.join(' ')}`)).sort();
      const file = path.join(__dirname, 'a11y-baseline', `${name}.json`);
      const known: string[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      if (process.env.A11Y_UPDATE_BASELINE) {                   // A11Y_UPDATE_BASELINE=1 npx playwright test ... to accept the current state
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(found, null, 2) + '\n');
        return;
      }
      const added = found.filter(f => !known.includes(f));
      const fixed = known.filter(k => !found.includes(k));
      if (fixed.length) testInfo.annotations.push({ type: 'a11y-fixed', description: `${fixed.length} baseline item(s) no longer found; remove them from ${path.basename(file)}: ${fixed.join('; ')}` });
      expect(added, `New accessibility violations (rule | selector). Full results are attached as axe-${name}.json.`).toEqual([]);
    });
  },
});
export { expect };
```

## Appendix H: `e2e/orders.a11y.spec.ts` (pattern to copy per page)

```ts
import { test, expect } from './axe.fixture';

test.describe('orders accessibility @a11y', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();   // app rendered before scanning
  });

  test('orders page has no new violations', async ({ expectNoNewA11yViolations }) => {
    await expectNoNewA11yViolations('orders-page');
  });

  test('archive dialog has no new violations', async ({ page, makeAxeBuilder, expectNoNewA11yViolations }) => {
    await page.getByRole('button', { name: 'Archive orders' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // CDK overlays render in .cdk-overlay-container at the end of <body>, outside the component.
    await expectNoNewA11yViolations('archive-dialog', makeAxeBuilder().include('.cdk-overlay-container'));
  });
});
```

## Appendix I: `playwright.config.ts` (relevant parts)

```ts
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  reporter: [['html', { open: 'never' }], ['line']],
  use: { baseURL: 'http://localhost:4200', trace: 'retain-on-failure' },
  webServer: { command: 'npx ng serve --port 4200', url: 'http://localhost:4200', reuseExistingServer: !process.env.CI, timeout: 180_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
```

## Appendix J: `.github/workflows/a11y.yml`

```yaml
# .github/workflows/a11y.yml
name: accessibility
on:
  pull_request:
  workflow_dispatch:
jobs:
  a11y:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22          # current axe/pa11y/Lighthouse CLIs need Node 22+
          cache: npm
      - run: npm ci
      - name: Lint templates (angular-eslint templateAccessibility)
        run: npx ng lint
      - name: Install browser
        run: npx playwright install --with-deps chromium
      - name: axe scans (fail on new violations only)
        run: npx playwright test --grep @a11y --forbid-only
        env:
          CI: true                  # playwright.config webServer starts `ng serve`
      - name: Upload Playwright report (axe JSON attached per test)
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: a11y-report
          path: playwright-report/
          retention-days: 14
```

---

## Sources

1. angular-eslint: https://github.com/angular-eslint/angular-eslint
2. Microsoft playwright-cli: https://github.com/microsoft/playwright-cli
3. axe-core (Deque): https://github.com/dequelabs/axe-core
4. `@axe-core/playwright`: https://www.npmjs.com/package/@axe-core/playwright
5. Playwright accessibility testing docs: https://playwright.dev/docs/accessibility-testing
6. GitHub awesome-copilot `a11y.instructions.md` (MIT): https://github.com/github/awesome-copilot/blob/main/instructions/a11y.instructions.md
7. Claude Code docs, path-scoped rules (`.claude/rules/`, `paths`): https://code.claude.com/docs/en/memory
8. Claude Code docs, hooks (PostToolUse, exit code 2, `tool_input.file_path`): https://code.claude.com/docs/en/hooks
9. Claude Code docs, skills: https://code.claude.com/docs/en/skills
10. WCAG 2.2 Understanding docs (1.4.3, 1.4.10, 1.4.12, 2.4.7, 2.5.8): https://www.w3.org/WAI/WCAG22/Understanding/
11. Accessibility Insights for Web: https://accessibilityinsights.io/docs/web/overview/
12. NVDA screen reader: https://www.nvaccess.org/
13. W3C WCAG-EM Report Tool: https://www.w3.org/WAI/eval/report-tool/
14. Lighthouse CI: https://github.com/GoogleChrome/lighthouse-ci
15. Guidepup: https://github.com/guidepup/guidepup

Research and reasoning for every choice: **accessibility-research-decisions** (companion doc).
