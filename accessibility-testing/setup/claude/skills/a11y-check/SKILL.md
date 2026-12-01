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
