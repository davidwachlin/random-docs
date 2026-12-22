# Keyboard navigation testing: available tools

Research summary, December 22, 2026. Based on vendor documentation and public repositories. None of the tools were run for this summary.

## Summary

No single tool verifies keyboard navigation. Rule-based scanners read the page without pressing keys, so they miss broken focus order, most focus traps, and widgets whose arrow keys don't work. Good coverage takes three kinds of tool:

1. **Tab-walking tools** press Tab through a page and report problems.
2. **Test frameworks** check that each custom widget responds to the right keys.
3. **Browser extensions** help a person judge whether the order makes sense and focus is easy to see.

**Suggested starting point for an Angular app tested with Playwright:**

- angular-eslint keyboard rules on every change
- Playwright keyboard tests for each custom widget and dialog
- Accessibility Insights "Tab stops" test on UI changes
- A trial of KeyLens as a non-blocking CI job

## Comparison

| Tool | Type | Presses real keys | Runs in CI | Cost |
|---|---|---|---|---|
| KeyLens | Tab-walking audit | Yes | Yes | Free, Apache-2.0 |
| Tactual | Keyboard probes and navigation cost | Yes, with `--probe` | Yes | Free, Apache-2.0 |
| Playwright | Test framework | Yes | Yes | Free, Apache-2.0 |
| Cypress | Test framework | Yes, with `cy.press()` | Yes | Free app, MIT |
| Testing Library user-event | Component tests | Simulated | Yes | Free, MIT |
| Angular CDK component harnesses | Component tests | Simulated in unit tests | Yes | Free, MIT |
| Accessibility Insights for Web | Guided manual test | You press them | No | Free, MIT |
| axe DevTools keyboard guided test | Guided or AI-assisted test | Yes | No | Commercial; check current plans |
| IBM Equal Access Accessibility Checker | Extension and scanner | No, draws the tab order | Scanner only | Free, open source |
| Firefox Accessibility Inspector | Browser DevTools | No, draws the tab order | No | Free |
| taba11y | Browser extension | No, draws the tab order | No | Free |
| axe-core | Rule scanner | No | Yes | Free, MPL-2.0 |
| angular-eslint | Template linter | No | Yes | Free, MIT |

## Tab-walking tools

### KeyLens (Progress / Telerik)

- **Official site:** https://telerik.github.io/keylens
- **GitHub:** https://github.com/telerik/keylens
- **What it does:** Opens a page in Chromium, Firefox or WebKit, presses Tab through it, and reports traps, unreachable controls, roving-tabindex problems, unusual focus order, missing or covered focus indicators, and broken skip links. Findings map to WCAG 2.2.
- **Install and run** (Node.js 22 or later):

```bash
npm install --save-dev @progress/keylens
npx playwright install chromium
npx @progress/keylens audit http://localhost:4200 --output cli,html
```

- **CI:** Exit code 0 is a pass, 1 means errors were found, 2 means the audit didn't finish. Warnings alone still pass.
- **Limits:**
  - Audits the page as first loaded. It doesn't open dialogs or menus, so those states need their own URL or fixture.
  - Doesn't verify arrow-key behavior in composite widgets.
  - Skips iframes and shadow DOM, and may miss changes in virtualized lists.
  - Its documentation doesn't describe login support.
- **Privacy:** Anonymous usage telemetry is on by default. The project says it excludes URLs and page content. Turn it off with `KEYLENS_TELEMETRY_OFF=1`.
- **Maturity:** New. It was announced on the Telerik blog on December 3, 2026.
- **More:** [Announcement](https://www.telerik.com/blogs/beyond-static-checks-testing-keyboard-navigation-keylens) · [Known limitations](https://telerik.github.io/keylens/guide/limitations)

### Tactual

- **Official site:** None found beyond the repository
- **GitHub:** https://github.com/tactual-dev/tactual
- **What it does:** Estimates how many keystrokes a screen-reader user needs to reach each control. With `--probe`, it also presses Tab, Enter and Escape to test menus, dialogs, tabs, disclosures and comboboxes. `--explore` opens hidden states first.
- **Install and run** (Node.js 20 or later):

```bash
npm install --save-dev tactual
npx tactual analyze-url http://localhost:4200 --explore --probe
```

- **Limits:** The screen-reader model is an estimate, not real output. Its maintainers say probe findings are warnings to verify.
- **Maturity:** Early. Version 0.5.0, one maintainer.

## Test frameworks

### Playwright

- **Official site:** https://playwright.dev
- **GitHub:** https://github.com/microsoft/playwright
- **What it does:** Sends real key presses and asserts where focus lands. It suits the checks tab-walkers can't make: arrow keys, Home/End, Escape, and focus returning after a dialog closes.

```ts
await page.getByRole('button', { name: 'Edit' }).press('Enter');
await expect(page.getByRole('dialog')).toBeVisible();
await page.keyboard.press('Escape');
await expect(page.getByRole('button', { name: 'Edit' })).toBeFocused();
```

- **Limits:** You write each expected behavior yourself. There is no built-in keyboard audit.

### Cypress

- **Official site:** https://www.cypress.io ([`cy.press()` docs](https://docs.cypress.io/api/commands/press))
- **GitHub:** https://github.com/cypress-io/cypress
- **What it does:** `cy.press()` sends native key events, so Tab moves focus as it would for a user. Version 15.1.0 extended it from Tab to arrows, Enter and other keys.
- **Best fit:** Teams already on Cypress. It adds little for a team using Playwright.

### Testing Library user-event

- **Official site:** https://testing-library.com/docs/user-event/intro
- **GitHub:** https://github.com/testing-library/user-event
- **What it does:** `user.tab()` and `user.keyboard()` simulate key presses in component tests.
- **Limits:** Simulated, so confirm real focus order in a browser test.

### Angular CDK component harnesses

- **Official site:** https://angular.dev/guide/testing/using-component-harnesses
- **GitHub:** https://github.com/angular/components
- **What it does:** Lets component tests send keys such as `TestKey.DOWN_ARROW` with `sendKeys()` and check `isFocused()`.
- **Limits:** In unit tests the key events are simulated and Tab doesn't move browser focus. Use them for a widget's own key handling, not page tab order.

## Browser tools for manual checks

### Accessibility Insights for Web (Microsoft)

- **Official site:** https://accessibilityinsights.io/docs/web/overview/
- **GitHub:** https://github.com/microsoft/accessibility-insights-web
- **What it does:** Its "Tab stops" test draws a numbered path as you press Tab, gives instructions on what to look for, and flags some failures itself, such as unreachable elements.
- **Limits:** You do the tabbing and confirm the results.
- **More:** [FastPass guide](https://accessibilityinsights.io/docs/web/getstarted/fastpass/)

### axe DevTools keyboard guided test (Deque)

- **Official site:** https://www.deque.com/axe/devtools/ ([keyboard test docs](https://docs.deque.com/devtools-for-web/4/en/devtools-igt-keyboard))
- **GitHub:** None for the extension; it's a commercial product. Its open-source engine is axe-core, listed below.
- **What it does:** Tabs through the page for you and checks for keyboard traps, missing focus indicators and skipped controls. An optional mode uses AI to analyze the stops, and a person confirms the findings.
- **Limits:** The documentation carries a "Not for use with personal data" notice and doesn't say where AI analysis runs. Get security approval before using it on pages with sensitive data.

### IBM Equal Access Accessibility Checker

- **Official site:** https://www.ibm.com/able/toolkit/verify/automated
- **GitHub:** https://github.com/IBMa/equal-access
- **What it does:** The browser extension has a keyboard checker mode that draws the tab order and highlights elements with possible keyboard problems. A separate npm package, `accessibility-checker`, runs the rule scan in CI.
- **Privacy:** IBM's project wiki says page data stays local.
- **Limits:** The drawn order can be wrong on complex pages, so confirm it by hand.

### Firefox Accessibility Inspector

- **Official site:** https://source.firefox.dev/docs/devtools-user/accessibility_inspector/index.html
- **GitHub:** No dedicated repository; it's part of Firefox
- **What it does:** "Show Tabbing Order" numbers every focusable item. "Check for issues > Keyboard" lists elements with keyboard problems. Nothing extra to install.
- **Limits:** The overlay is a snapshot and doesn't update when the page changes.

### taba11y

- **Official site:** [Chrome Web Store](https://chromewebstore.google.com/detail/taba11y-tab-order-accessi/aocppmckdocdjkphmofnklcjhdidgmga) · [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/taba11y/)
- **GitHub:** Not found
- **What it does:** Calculates the tab order and draws it as a path or highlights.
- **Limits:** Visual only. A Chrome Web Store reviewer reported weak handling of floating menus.

## Static checks

### axe-core (Deque)

- **Official site:** https://www.deque.com/axe/axe-core/
- **GitHub:** https://github.com/dequelabs/axe-core
- **What it does:** Catches markup that causes keyboard problems. Relevant rules include `scrollable-region-focusable`, `nested-interactive`, `frame-focusable-content`, `aria-hidden-focus`, `tabindex` and `skip-link`.
- **Limits:** Presses no keys, so a clean result doesn't show that keyboard navigation works.
- **Playwright integration:** `npm install --save-dev @axe-core/playwright`

### angular-eslint

- **Official site:** None found beyond the repository
- **GitHub:** https://github.com/angular-eslint/angular-eslint
- **What it does:** Flags template mistakes before the app runs: `click-events-have-key-events`, `interactive-supports-focus`, `mouse-events-have-key-events` and `no-autofocus`, all in the `templateAccessibility` preset. Turn on `no-positive-tabindex` separately.
- **Install:** `ng add angular-eslint@<your Angular major version>`

## What to test against

The W3C **ARIA Authoring Practices Guide** describes the expected keys for each widget type, so it works as the specification for keyboard tests.

- **Official site:** https://www.w3.org/WAI/ARIA/apg/
- **GitHub:** https://github.com/w3c/aria-practices

| WCAG criterion | Question to answer | Best checked with |
|---|---|---|
| 2.1.1 Keyboard | Can every action be done without a mouse? | KeyLens, Playwright, manual |
| 2.1.2 No Keyboard Trap | Can focus always leave a component? | KeyLens, axe DevTools, manual |
| 2.4.1 Bypass Blocks | Does the skip link move focus? | KeyLens, Playwright |
| 2.4.3 Focus Order | Does the order make sense? | Accessibility Insights, manual |
| 2.4.7 Focus Visible | Is focus always visible? | KeyLens, manual |
| 2.4.11 Focus Not Obscured | Is the focused item hidden by a sticky header or banner? | KeyLens, manual |

Whichever tools are used, finish with a person completing the main tasks using only the keyboard.
