---
name: figma-fidelity
description: Check an Angular screen or component against its Figma frame (stored design values, computed-style test, side-by-side images) and fix real differences. Use when implementing or changing UI for a story with Figma designs, when asked whether a screen matches Figma, or before updating visual regression baselines.
---

# Figma fidelity check

Config: `visual-fidelity.json` in the repo root. One entry per screen: `name`, `story` (Jira key), optional `feature`/`release`, `figma` (frame URL with `node-id`), `path`, optional `selector`, optional `elements` map of Figma layer → CSS selector.

Scripts:
- `scripts/figma-pull.mjs` stores Figma data in `design-specs/<screen>/` (REST API; skips unchanged files and frames; logs design changes).
- `e2e/figma-styles.spec.ts` checks computed CSS against the stored values (no Figma token needed).
- `scripts/figma-compare.mjs` writes Figma | App | Diff images to `.visual-fidelity/<screen>/`.

## Steps

1. **Find the frames.** Use the Figma links on the Jira story. If a link has no `node-id` (file or page only), run `node scripts/figma-pull.mjs --list <link>` and pick the frames with the user's guidance. One story can have several frames (states, sizes): add one screen entry per frame, all with the same `story`. Show the user the new entries.
2. **Pull:** `node scripts/figma-pull.mjs --story <KEY>`. `FIGMA_TOKEN` must be set; if it isn't, stop and ask the user. If the output says **DESIGN CHANGED**, read `design-specs/<screen>/changes.txt` and tell the user before continuing.
3. **Read** `design-specs/<screen>/spec.txt` for the design values. `=name` after a value is the Figma variable bound to it (a label; check by value either way). The header shows how much of the frame is bound to variables. Do NOT read `node.json`. Don't call Figma MCP `get_variable_defs` for frames that are already stored. Use `get_design_context` only when you need code hints the spec doesn't have.
4. **Elements map:** if the screen has none, write one mapping the important layers (by path from spec.txt, e.g. `"Actions/Review"`) to CSS selectors: containers with padding/gap, buttons, headings, body text, colored surfaces. Don't map every layer.
5. Make sure the dev server is running (`curl -sf <baseUrl>`; if not, start `npm start` in the background and wait).
6. **Style check:** `npx playwright test e2e/figma-styles.spec.ts -g "<screen>"`. Each failure line names the element, property, expected value (with the Figma variable name if bound) and actual value.
7. **Visual check:** `node scripts/figma-compare.mjs --only <screen>`. Read `.visual-fidelity/summary.json`, then `.visual-fidelity/<screen>/side-by-side.png`, then each `region-N.png` crop. Don't open full-size images unless a crop is unclear.
8. **Fix** the cause. Use the app's CSS custom property when one exists for the value; otherwise match the value. Re-run steps 6–7.
9. **Stop** when the style check passes (or only has mismatches you've explained) and the remaining visual differences are text anti-aliasing (thin colored outlines around glyphs, usually a few percent). Don't chase 0%.
10. **Report:** what you fixed, mismatch % before and after, anything still different and why, and the path `.visual-fidelity/report.html` for the user.

## Notes

- `row-gap`/`column-gap` "normal": spacing is done with margins. Prefer `gap` on the flex/grid container, or tell the user.
- `line-height` "normal": no explicit line-height. Figma always has one; set it.
- If a check is wrong for a good reason, narrow it with `"props"` or `"skip"` on that element and tell the user why.
- Raw (unbound) values in the design are normal input, not design errors. Don't report them as defects.
- Commit changes to `design-specs/` text files (spec.txt, spec.json, meta.json, changes.txt, index, CHANGES.md) with the story's code. The diff is the record of what the design said.

## Do not

- Do not run Playwright `--update-snapshots` for regression tests unless the user asks.
- Do not commit `.visual-fidelity/`, `design-specs/**/node.json` or `design-specs/**/*.png`.
- Do not use Figma images as regression baselines; regression baselines are approved app screenshots.
