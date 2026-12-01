# Figma ↔ Angular visual fidelity

Research and scripts (November 2026, revision 3.1) for building Angular 20 UIs from Figma with Claude Code, Playwright and the Figma MCP server / REST API.

| File | What it is |
|---|---|
| [figma-visual-fidelity-angular.md](figma-visual-fidelity-angular.md) | Main guide: tools, workflows, the local design store, side-by-side comparison, computed-style tests |
| [figma-pull.mjs](figma-pull.mjs) | Pulls frames, specs, images and variables into a committed `design-specs/` store |
| [figma-compare.mjs](figma-compare.mjs) | Side-by-side and pixel-diff comparison of Figma frames vs the running app |
| [figma-styles.spec.ts](figma-styles.spec.ts) | Playwright test comparing design values with computed CSS |
| [visual-fidelity.example.json](visual-fidelity.example.json) | Example config |
| [skills/figma-fidelity](skills/figma-fidelity/SKILL.md) | Claude Code skill; copy into the repo's `.claude/skills/` |
