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
