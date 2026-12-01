# Accessibility testing for the Angular app: research and decision record

**What this is:** the research behind the accessibility testing setup, and the decisions it led to. Each finding says where it comes from, what it showed, and which decision it drives. The step-by-step setup is in the companion doc, **accessibility-implementation-todo**.
**Context:** Angular 20 app using Angular CDK (virtual scrolling, overlays), no Angular Material. Built with Claude Code in VS Code. Browser automation through Playwright and playwright-cli (not the Playwright MCP server). CI on GitHub Actions. Internal, health-related app.
**Date:** December 1, 2026. Tool versions and dates are as of then.
**Supersedes:** the earlier research drafts named `accessibility-testing-tools-angular`.

---

## 1. Decisions at a glance

| # | Decision | Main reason | Findings |
|---|---|---|---|
| D1 | Use **several layers** of checks (lint, axe scans, scripted checks, manual testing). Never rely on one tool. | No single tool catches most problems. In our own test, axe found 2 of 8 planted defects. | F1, F2 |
| D2 | **Lint templates with angular-eslint's accessibility preset**, plus `button-has-type` and `no-positive-tabindex`. Run it in CI and on every edit Claude makes (hook). | Cheapest layer; catches click-without-keyboard and label mistakes before a browser opens. | F2, F9 |
| D3 | **Use axe-core (`@axe-core/playwright`) as the automated engine** in Playwright tests, with WCAG 2.2 tags and the `target-size` rule switched on. | Current, maintained, runs locally, and is what Playwright's docs use. `target-size` (WCAG 2.2) is off by default. | F3, F5, F6 |
| D4 | **CI fails only on new violations**, using a committed baseline of rule + selector pairs. | Lets the team adopt checks without fixing every existing issue first, while stopping regressions. | F2, F5 |
| D5 | **Give Claude scripted checks, not just instructions:** a small project skill (`a11y-check`) with tested scripts for axe, keyboard and focus, text spacing, reflow, virtual scroll and colour contrast, run through playwright-cli. | Language models make up details in accessibility audits; tool output keeps findings verifiable. No existing skill does this without a vendor MCP server. | F4, F8 |
| D6 | **Evidence rules for the agent:** every finding cites tool output, colours are measured never estimated, no claims about screen-reader speech or conformance. | Studies show low accuracy and invented values when models judge accessibility on their own. | F4 |
| D7 | **Keep Lighthouse out of Playwright.** Use it only for an optional score trend, with local file output. | Lighthouse's accessibility score uses a subset of axe, and the Playwright bridge package is unmaintained. | F6 |
| D8 | **No cloud scanning services by default** (Deque cloud/MCP, GitHub accessibility scanner with Copilot, Lighthouse CI public storage, BrowserStack). | They send page content, screenshots or results off the machine. | F7, F8 |
| D9 | **CI runs on Node 22.** | Current versions of axe CLI, pa11y, Lighthouse CI and Unlighthouse require Node 22+. | F5 |
| D10 | **Manual testing is planned work:** Accessibility Insights for Web on UI changes, screen-reader passes (NVDA, VoiceOver) before releases. | Automated checks miss whole categories (names that make sense, announcements, error flows). | F1, F2, F10 |
| D11 | **Target WCAG 2.2 AA.** | Covers the WCAG 2.1 AA legal floor in US rules and matches current VPAT editions. | F11 |

---

## 2. Findings

### F1. Automated tools catch roughly a third to a half of accessibility problems

**Sources and context:**
- **Deque, "Automated Accessibility Coverage Report" (2021).** Deque makes axe-core. They looked at over 2,000 first-time audits covering nearly 300,000 issues, and counted how many of the issues axe-core would have found automatically. Result: **57% of issues by volume.** Seven success criteria made up over 80% of all issues (led by page language, contrast, bypass blocks, alt text, and name/role/value) [1].
- **GOV.UK, "What we found when we tested tools on the world's least-accessible webpage" (2017).** The UK Government Digital Service built a page with 143 known barriers and ran 10 automated tools against it. **29% of the barriers were found by no tool at all**, and the best single tool found 37–41% [2].
- **WebAIM Million (2026).** WebAIM scans the home pages of the top million websites every year with its WAVE engine. In 2026, **95.9% had detectable WCAG failures**, averaging 56.1 errors per page, up for the first time in six years. Pages using ARIA averaged **59.1 errors vs 42** without. WebAIM links part of the rise to AI-assisted coding [3].

**What it means:** the two coverage numbers answer different questions. Deque's says the common problems are the ones tools find, which is why automated scans in CI are worth having. GOV.UK's says a clean automated result proves little, which is why manual testing stays in the plan. WebAIM's ARIA and AI-coding findings matter directly here: this app is written with an AI coding agent and uses ARIA in custom widgets, so the agent's coding rules and the lint hook are prevention, not just detection.
**Drives:** D1, D2, D10.
**Caveat:** both coverage studies are old (2017, 2021), and no independent 2024–2026 repeat was found.

### F2. Our own test: each layer caught different defects (tested December 2026)

To check F1 on this stack, we built a small **Angular 20 + CDK app with 8 planted defects** and ran every layer against it: angular-eslint 20.7, axe-core 4.14.1 via playwright-cli 0.1.25, and the scripts in the TODO doc.

| Planted defect | WCAG | angular-eslint | axe-core | Scripts (a11y-check skill) |
|---|---|---|---|---|
| Input whose only "label" is a placeholder | 3.3.2, 1.3.1 | – | – (axe accepts a placeholder as a name) | ✔ focus-walk: `nameFrom: "placeholder only"` |
| `(click)` on a `div` | 2.1.1 | ✔ two rules | – | ✔ focus-walk: mouse-only clickable |
| Grey hint text (#aaa on white) | 1.4.3 | – | ✔ ratio 2.32, required 4.5 | ✔ contrast.mjs (same 2.32) |
| `outline: none` on a button | 2.4.7 | – | – | ✔ focus-walk: `focusIndicator: false` |
| 18×18 px icon button | 2.5.8 | – | ✔ (only with `target-size` switched on) | – |
| Fixed-height card that clips text under 1.4.12 spacing | 1.4.12 | – | – | ✔ text-spacing: 40px box, 96px content |
| 700px table at 320px width | 1.4.10 | – | – | ✔ reflow (flagged as a possible table exception) |
| Virtual list without `aria-setsize`/`aria-posinset` | 1.3.1, 4.1.2 | – | – (only a "needs review" on scrolling) | ✔ virtual-scroll |
| **Caught** | | **1 of 8** | **2 of 8** | **7 of 8** (target size is axe's job) |

Also found:
- **CDK dialog:** with the dialog open, a **whole-document axe scan covered the overlay.** It found the dialog's undersized close button and attributed it to `app-confirm-dialog`. A scan scoped to the page component would have missed it, because CDK overlays render at the end of `<body>`.
- **The close button's name was "x".** No tool flagged it; a person has to judge whether a name makes sense.
- **`aria-hidden-focus` on `.cdk-focus-trap-anchor`** appeared as "needs review", not as a violation. That's known CDK noise, so the agent is told to drop it.
- **The baseline gate worked:** no new violations passed, an added `<img>` without alt failed, and a fixed issue produced a "remove from baseline" note.

**What it means:** on this stack, the scripted checks found most of what lint and axe missed, and only one planted defect was caught by more than one layer.
**Drives:** D1, D2, D3, D4, D5.
**Limits:** this is one small page with defects chosen by us, not a coverage study. Treat it as a smoke test that each layer works and is needed.

### F3. WCAG 2.2 support in automated tools is thin

**Sources and context:** when axe-core added its first WCAG 2.2 support (version 4.5, 2022), Deque said **target-size would likely be the only new WCAG 2.2 rule it adds**, and the rule is **off by default** [4]. Our test (F2) confirmed it's still off in 4.14.1: it only reported the 18 px button after we enabled it. Most other 2.2 additions, such as Focus Not Obscured (2.4.11), Dragging Movements (2.5.7), Consistent Help (3.2.6), Redundant Entry (3.3.7) and Accessible Authentication (3.3.8), need human judgment.

**What it means:** the team's axe configuration must turn `target-size` on, and the 2.2 criteria need manual checks or scripted evidence. Focus-not-obscured is partly covered by the focus-walk script.
**Drives:** D3, D10.

### F4. Language models are unreliable accessibility auditors on their own

**Sources and context:**
- **López-Gil & Pereira, *Universal Access in the Information Society* (Springer, 2024).** They had LLMs evaluate WCAG criteria with scripts. The models found some issues that rule-based tools missed, but reached only **0–59% accuracy on test cases designed to pass**: they reported problems that weren't there [5].
- **ASSETS 2025 benchmark (arXiv 2509.18965).** Tested vision-capable models on document accessibility and recorded **made-up contrast colour values** [6].
- Other 2025 studies reviewed reach the same conclusion: use models as helpers whose findings are checked, not as auditors.

**What it means:** "be careful" isn't enough in a prompt. The skill gives Claude tools that measure, plus rules that tie every finding to tool output. In practice:
- contrast is quoted from axe or computed by `contrast.mjs`, never estimated;
- names come from the browser, not from reading the template;
- screen-reader behaviour is marked "needs screen-reader check";
- "needs review" items are listed for a person;
- the agent never claims conformance.

**Drives:** D5, D6.

### F5. Tool health: what's maintained, what's stale, and Node 22

**Sources and context:** npm registry and GitHub checks on November 30, 2026.

| Tool | Status |
|---|---|
| `@axe-core/playwright` 4.14.1 | Released Nov 24, 2026, in step with axe-core. Used in Playwright's official accessibility docs [7][8] |
| `axe-playwright` (community) | Last release Sept 2025 |
| `axe-html-reporter` | Last release Sept 2024 |
| `playwright-lighthouse` | Last release Jan 2024; supports only up to Lighthouse 11 [9] |
| `@axe-core/cli` 4.14.1 | Needs Node 22.12+ |
| pa11y 10 / pa11y-ci 5 | Need Node 22.13+ |
| `@lhci/cli` 0.16.1 | Needs Node 22.19+ |
| Unlighthouse 0.20 | Needs Node 22.18+ [10][11][12] |
| `stylelint-a11y` | Original unpublished since 2020; the maintained fork is `@double-great/stylelint-a11y` [13] |

**What it means:**
- Build on `@axe-core/playwright` and avoid the stale wrappers.
- Run CI on Node 22.
- None of the CLI scanners comes with a "fail only on new violations" mode for axe results. IBM's accessibility-checker is the exception, with built-in baselines. So the Playwright fixture does the baseline itself: rule + selector, committed per page.

**Drives:** D3, D4, D9.

### F6. Lighthouse adds a score, not detection

**Sources and context:**
- Lighthouse 13.6 bundles axe-core 4.14.0. Its accessibility category is a **weighted score over a subset of axe rules** (76 audits, 58 weighted) [14][15].
- Lighthouse's multi-step "user flow" API officially accepts only a Puppeteer page [16].
- The Playwright bridge is unmaintained (F5) and audits a fresh page load, not the state after clicking through the app.

**What it means:** for finding problems inside Playwright tests, Lighthouse adds nothing axe doesn't already do. A score trend can still be useful for reporting, as a separate optional job, but a score of 100 is not WCAG conformance.
**Drives:** D7.

### F7. Several "more coverage" options send data off the machine

**Sources and context:**

| Option | What leaves the machine |
|---|---|
| Lighthouse CI default `temporary-public-storage` | Reports go to Google Cloud Storage, readable by anyone with the link [17] |
| `@axe-core/watcher` | Results go to Deque's cloud; Deque's docs say it's not for personal data [18] |
| Deque Axe MCP Server and paid "remediate" | Issues go to Deque [19] |
| GitHub's `accessibility-scanner` action | Files issues, can assign them to Copilot, and stores screenshots on a branch [20] |
| BrowserStack screen-reader automation | Runs the app in BrowserStack's cloud [21] |

Claude Code itself sends whatever pages and outputs it reads to the model provider.

**What it means:**
- Every gate in the plan runs locally or on the CI runner.
- Lighthouse CI, if used, writes to the filesystem.
- The agent checks only the local dev server with test data, under the organisation's approved Claude agreement.

**Drives:** D8.

### F8. What's available for Claude Code, and why we built a small skill

**Sources and context:** we read the source of the main public assets (November 30, 2026).

| Asset | What it is | Verdict |
|---|---|---|
| **Deque `axe-accessibility`** Claude Code plugin (MIT, Anthropic-verified) [19] | Skills that drive Deque's Axe MCP Server: scan, triage AI findings vs "needs review", batch fixes, rescan, stop after 5 rounds | **Best workflow found. Not adopted by default:** the server is proprietary, needs a Deque account, and paid fixes send issues to Deque (F7). Its loop was copied into the `a11y-check` skill using local tools |
| **GitHub awesome-copilot `a11y.instructions.md`** (MIT, 731 lines, WCAG 2.2) [22] | 38+ anti-patterns, each with severity, detection hint, WCAG reference and fix, including an Angular section (NG1–NG4) | **Adopted** as the skill's reference file, downloaded unchanged. It's 27.6 KB, too big to load every time a template is touched; trimming non-Angular sections saved only 11% |
| awesome-copilot `accessibility-runtime-tester.agent.md` (MIT) [23] | Keyboard-first runtime testing agent that drives the Chrome DevTools MCP | Not adopted: the focus-walk script and skill cover its workflow with playwright-cli |
| **Community-Access `accessibility-agents`** v7.1 (MIT) [24] | 113 skills, agents, edit-blocking hooks, MCP server | **Not adopted.** Its Angular notes skill (`kb-framework-accessibility`) **can't be used on its own**: its frontmatter sets `disable-model-invocation: true` and `user-invocable: false`, so it only loads through the pack's own agents (verified by installing it). Its Angular points are in our Angular rule file |
| testdino `playwright-skill` `core/accessibility.md` (MIT) [25] | Large Playwright accessibility guide: axe fixtures, keyboard and focus tests | Optional reference. Its repo also ships a skill named `playwright-cli` that clashes with Microsoft's, so install only the `core` pack if used |
| Anthropic `design` plugin `accessibility-review` [26] | Checklist only, WCAG 2.1, runs no tools | Not adopted. It cites a 44×44 px target, which is AAA, not the 24×24 px AA requirement |
| Others (Addy Osmani web-quality-skills, wshobson, VoltAgent) [27] | Checklists or generic personas | Not adopted |

**What it means:** nothing existing combines local tools, playwright-cli and Angular CDK awareness. The smallest thing that does is:
- a project skill with six short scripts plus a procedure;
- the downloaded awesome-copilot reference;
- a short Angular rule.

All of it was tested (F2).
**Drives:** D5, D8.

### F9. Angular 20 specifics

**Sources and context:** angular-eslint, Angular CLI and Angular docs; checked in our test app.
- **angular-eslint:** major version must match Angular (`angular-eslint@20`) [28]. Its `templateAccessibility` preset has 11 rules and isn't part of `templateRecommended` [29]. However, **`ng add angular-eslint@20` already adds `templateAccessibility` to the generated config** (verified), so on a fresh setup nothing extra is needed. `button-has-type` and `no-positive-tabindex` are outside the preset and must be turned on.
- **Unit-test runners:** Angular 20's Vitest builder is experimental. Karma is deprecated but runs in a real browser. jsdom-based runners can't check colour contrast [30][31][32].
- **`@angular/aria`** (headless accessible widgets) is stable only from Angular 22, so it isn't available on 20 [33].
- **CDK overlays** (dialog, menu, overlay) render in `.cdk-overlay-container` at the end of `<body>`. Verified in F2.
- **Virtual scroll** only renders visible rows, so axe can't see the full list, and position attributes must be set by hand. Verified in F2.

**What it means:**
- Lint runs as generated.
- Component-level axe tests are optional and need a real-browser runner to cover contrast.
- The agent's rule and scripts handle overlays and virtual lists explicitly.

**Drives:** D2, D3, D5.

### F10. Manual and screen-reader testing tools

**Sources and context:**
- **Accessibility Insights for Web (Microsoft, free).** Its three modes:
  - FastPass: automated checks plus a guided Tab-stops test, about 5 minutes.
  - Quick Assess: top 10 WCAG 2.2 AA criteria, about 30 minutes.
  - Assessment: 24 guided tests.

  Telemetry is opt-in and excludes URLs and page content [34][35].
- **Guidepup** (MIT) automates real VoiceOver (macOS) and NVDA (Windows) from Playwright, and has a GitHub Action. No JAWS support [36].
- **W3C WCAG-EM 2.0** (July 2026) describes how to scope, sample, evaluate and report an audit, and has a free report tool [37].
- **VPAT 2.5Rev** is the current template for accessibility conformance reports [38].

**What it means:** Accessibility Insights is the safest guided-manual tool for a health app. Screen-reader checks stay human, with Guidepup as a later option for a few critical flows.
**Drives:** D10.

### F11. Standards and dates

**Sources and context:**
- **DOJ ADA Title II** uses WCAG 2.1 AA. An April 20, 2026 interim rule moved compliance to April 26, 2027 (large entities) and April 26, 2028 (smaller) [39].
- **HHS Section 504** uses WCAG 2.1 AA. A May 11, 2026 interim rule moved compliance to May 11, 2027 (15+ employees) and May 10, 2028 (fewer) [40].
- Current VPAT editions include WCAG 2.2 [38].

Which rule applies to an internal tool depends on the organisation, so check with your accessibility team.

**Drives:** D11.

---

## 3. Options not chosen

| Option | Why not (now) | Revisit if |
|---|---|---|
| Deque `axe-accessibility` plugin + Axe MCP Server | Proprietary server, Deque account, paid fixes send data to Deque | Security approves Deque as a processor and the paid rules' extra coverage is wanted |
| GitHub `accessibility-scanner` action | Needs a fine-grained PAT, files issues, can send to Copilot, stores screenshots | Scheduled scans of a non-sensitive environment are wanted |
| pa11y-ci URL sweeps | Overlaps axe in Playwright; Node 22+ | Many static routes need a quick sweep without writing tests |
| Lighthouse CI (score trend) | Adds a score, not detection | Stakeholders want a trend chart (use filesystem output) |
| Storybook addon-a11y | Needs Storybook (Angular 20 must use the Webpack framework) | The team adopts Storybook |
| Component-level axe tests (Karma/Vitest) | Optional; contrast needs a real-browser runner | Custom widgets grow; Angular is upgraded to 21+ (Vitest browser mode stable) |
| Guidepup screen-reader automation | Needs macOS/Windows runners and OS permission changes | A few critical flows need repeatable screen-reader checks |
| Community-Access accessibility-agents | Too heavy; its Angular skill can't be used on its own | — |

## 4. Open questions to settle at work

1. Which standard is the app audited against (WCAG 2.1 AA or 2.2 AA), and by whom?
2. Is the app's test data synthetic? The agent should only ever see synthetic data.
3. Can CI runners reach `localhost` servers started by Playwright? (Standard on GitHub-hosted runners; check self-hosted ones.)
4. Is there an organisational accessibility team or tool already in use (for example a commercial scanner) that this should report into?

---

## Sources

1. Deque, Automated Accessibility Coverage Report (2021). https://www.deque.com/automated-accessibility-coverage-report/
2. GOV.UK Accessibility blog, "What we found when we tested tools on the world's least-accessible webpage" (2017). https://accessibility.blog.gov.uk/2017/02/24/what-we-found-when-we-tested-tools-on-the-worlds-least-accessible-webpage/
3. WebAIM, The WebAIM Million (2026). https://webaim.org/projects/million/
4. Deque, "axe-core 4.5: First WCAG 2.2 support and more" (2022). https://www.deque.com/blog/axe-core-4-5-first-wcag-2-2-support-and-more/
5. López-Gil & Pereira, LLMs for WCAG evaluation, *Universal Access in the Information Society* (Springer, 2024). https://link.springer.com/10.1007/s10209-024-01108-z
6. Accessibility evaluation benchmark with vision-language models, arXiv 2509.18965 (ASSETS 2025). https://arxiv.org/pdf/2509.18965
7. `@axe-core/playwright` on npm. https://www.npmjs.com/package/@axe-core/playwright
8. Playwright docs, Accessibility testing. https://playwright.dev/docs/accessibility-testing
9. `playwright-lighthouse` on GitHub. https://github.com/abhinaba-ghosh/playwright-lighthouse
10. `@axe-core/cli` on npm. https://www.npmjs.com/package/@axe-core/cli
11. `pa11y-ci` on npm. https://www.npmjs.com/package/pa11y-ci
12. `@lhci/cli` on npm. https://www.npmjs.com/package/@lhci/cli
13. `@double-great/stylelint-a11y` on npm. https://www.npmjs.com/package/@double-great/stylelint-a11y
14. `lighthouse` on npm. https://www.npmjs.com/package/lighthouse
15. Chrome for Developers, Lighthouse accessibility scoring. https://developer.chrome.com/docs/lighthouse/accessibility/scoring
16. Lighthouse docs, User flows. https://github.com/GoogleChrome/lighthouse/blob/main/docs/user-flows.md
17. Lighthouse CI configuration (upload targets). https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/configuration.md
18. Deque docs, axe Watcher for Playwright Test. https://docs.deque.com/devtools-for-web/4/en/wa-js-playwright-test
19. Deque `axe-accessibility` plugin: https://github.com/dequelabs/axe-accessibility · https://claude.com/plugins/axe-accessibility · free plan announcement https://www.deque.com/?p=65643
20. GitHub `accessibility-scanner`. https://github.com/github/accessibility-scanner
21. BrowserStack screen reader automation. https://www.browserstack.com/docs/accessibility/screen-reader-launcher/screen-reader-automation-overview
22. GitHub awesome-copilot, `instructions/a11y.instructions.md`. https://github.com/github/awesome-copilot/blob/main/instructions/a11y.instructions.md
23. GitHub awesome-copilot, `agents/accessibility-runtime-tester.agent.md`. https://github.com/github/awesome-copilot/blob/main/agents/accessibility-runtime-tester.agent.md
24. Community-Access, accessibility-agents. https://github.com/Community-Access/accessibility-agents
25. testdino-hq, playwright-skill `core/accessibility.md`. https://github.com/testdino-hq/playwright-skill/blob/main/core/accessibility.md
26. Anthropic knowledge-work-plugins, `design/skills/accessibility-review`. https://github.com/anthropics/knowledge-work-plugins/blob/main/design/skills/accessibility-review/SKILL.md
27. Addy Osmani, web-quality-skills `accessibility`. https://github.com/addyosmani/web-quality-skills/blob/main/skills/accessibility/SKILL.md
28. angular-eslint README. https://github.com/angular-eslint/angular-eslint
29. angular-eslint template plugin rules. https://github.com/angular-eslint/angular-eslint/blob/main/packages/eslint-plugin-template/README.md
30. Angular CLI PR #30130 (experimental Vitest builder). https://github.com/angular/angular-cli/pull/30130
31. angular.dev, Migrating to Vitest. https://angular.dev/guide/testing/migrating-to-vitest
32. jest-axe README (colour contrast under jsdom). https://www.npmjs.com/package/jest-axe
33. angular.dev, Angular v22 event page (`@angular/aria` stable). https://angular.dev/events/v22
34. Accessibility Insights for Web, FastPass. https://accessibilityinsights.io/docs/web/getstarted/fastpass/
35. Accessibility Insights FAQ (telemetry). https://accessibilityinsights.io/docs/web/reference/faq/
36. Guidepup. https://github.com/guidepup/guidepup
37. W3C, WCAG-EM 2.0 (2026). https://www.w3.org/TR/2026/NOTE-wcag-em-2-20260723/
38. Section508.gov, How to create an ACR with a VPAT. https://www.section508.gov/sell/how-to-create-acr-with-vpat/
39. Federal Register, DOJ Title II compliance date extension (Apr 20, 2026). https://www.federalregister.gov/documents/2026/04/20/2026-07663/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web
40. Federal Register, HHS Section 504 compliance date extension (May 11, 2026). https://www.federalregister.gov/documents/2026/05/11/2026-09266/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web
