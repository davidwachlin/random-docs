# Figma ↔ Angular visual fidelity: tools, workflows, and scripts

**For:** building and maintaining Angular 20 UIs from Figma with Claude Code (VS Code extension), Playwright, and the Figma MCP server, where one Figma file covers a project and Jira stories link to it.
**Researched:** November 2026. Versions and limits change, so check the linked sources before relying on a number.

**Revision 3.1:** the compare script and style test no longer wait for `networkidle` (discouraged by Playwright, flagged by `eslint-plugin-playwright`, and it can hang on polling); they wait for the screen's `waitFor`/`selector` element instead. Set `waitFor` on screens whose data loads after the page.

**Revision 3** (built on the access check and decisions summarized in section 8):
- **Checks compare values first.** The style test compares the values the design states with computed CSS, whether or not a Figma variable is bound. Variable names appear only as labels. Comparing token names is an optional later layer; section 8.3 describes how to build it.
- **`figma-pull` reworked for stories:**
  - a committed store (`design-specs/`) with story, feature and release metadata and an index;
  - a `--list` mode for Jira links that point only at a file or page;
  - a change audit for when the design moves mid-story (`changes.txt`, `CHANGES.md`, history);
  - variable names next to values, with the mode they resolved in;
  - a report of how much of each frame is bound to variables.
- **CI needs no Figma token.** The style test reads the stored specs.
- **Answers to the three open questions** (section 9).
- **Removed:** the Enterprise questions (answered), Argos, accepted deviations. Code Connect is cut to a short note.

---

## TL;DR: the recommended stack

| Job | Use | Why |
|---|---|---|
| Design context while implementing | **Figma MCP server** (`get_design_context`, `get_screenshot`) + the official **implement-design** skill | Code hints for the component being built. Interactive, enters Claude's context. |
| **Store design values once, per story** | **`figma-pull.mjs`** (Appendix A) | REST pull into `design-specs/`. `spec.txt` has one line per layer with variable names as labels. It records versions, detects design changes, and keeps an index by story. Costs no Claude context and one cheap API call when nothing changed. |
| **Exact values match the design** | **`figma-styles.spec.ts`** (Appendix C) | Playwright test comparing computed CSS with the stored values: `padding-top expected 10px [spacing/sm], got 12px`. Text output, no Figma token, runs in CI. |
| **Figma vs. app, side by side** | **`figma-compare.mjs`** (Appendix B) | `side-by-side.png` + zoomed region crops for Claude; HTML report (side by side / overlay / swipe / diff) for you. |
| Agent drives the browser | **Playwright CLI** (`@playwright/cli`) with its skill | Fewer tokens than Playwright MCP. |
| Agent inspects computed CSS | **Chrome DevTools MCP** | Exact computed styles and box sizes. |
| Visual regression gate (CI) | **Playwright `toHaveScreenshot()`** in the Playwright Docker image | Baselines are approved **app** screenshots, never Figma. |

**Three layers of checking:**
1. **Style test (design values → computed CSS):** exact, textual, cheap. Catches wrong colors, spacing, radius and type. Doesn't see layout.
2. **Visual comparison (Figma image → app image):** catches layout and "looks wrong". Noisy, because Figma renders text differently from Chrome. Run locally.
3. **Visual regression (approved app → app):** strict CI gate for unintended changes. Figma is never the baseline.

---

## 1. Figma access: what each route is for

### 1.1 Figma MCP server (official, remote)

Tools include `get_design_context`, `get_variable_defs`, `get_screenshot`, `get_metadata`, `whoami`, and `create_design_system_rules`.
Source: https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts

- **Everything an MCP tool returns goes into Claude's context,** including screenshots. MCP signs in through OAuth, so it can't run unattended (no CI).
- **Rate limits:** Full and Dev seats on Enterprise get up to 600 calls/day, 20/min. Source: https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/
- **Use it for:** `get_design_context` on the component being built (generated code you convert to Angular), and `get_screenshot` when Claude needs to see a frame that isn't stored. `get_variable_defs` is fine for a quick look at one frame. For stored frames, `spec.txt` already has the values and names.
- `get_design_context` returns React + Tailwind by default. Put "Angular 20 standalone components, signals, SCSS; use our CSS custom properties; reuse components in `src/app/shared`" in a rules file (`create_design_system_rules` generates a starting point) so it isn't repeated.

**Install (Claude Code):**
```bash
claude mcp add --transport http figma https://mcp.figma.com/mcp
```
Setup guide: https://github.com/figma/mcp-server-guide

### 1.2 Skills: install only what you use

The official Figma plugin (`/plugin marketplace add figma/mcp-server-guide` → `/plugin install figma`) ships the MCP server plus many skills. Most are for **writing** to Figma, FigJam and slides. Every installed skill's description sits in Claude's context in every session, and plugin skills can't be hidden one by one. If you only read from Figma, install just the design-to-code skill and add the MCP server separately:
```bash
npx -y skills add figma/mcp-server-guide --skill figma-implement-design --agent claude-code   # project .claude/skills
claude mcp add --transport http figma https://mcp.figma.com/mcp
```
A copied skill doesn't pick up plugin updates; re-run the command occasionally. The skill's main rule is never to implement from assumptions: fetch design context and a screenshot first. With a stored spec, "fetch" can mean reading `spec.txt` and the stored PNG.
Source: https://developers.figma.com/docs/figma-mcp-server/skill-figma-implement-design

### 1.3 Figma REST API (what the scripts use)

| Endpoint | Gives you | Scope |
|---|---|---|
| `GET /v1/files/:key/meta` | File `version`, last touched. **Cheap version check.** | `file_metadata:read` |
| `GET /v1/files/:key/nodes?ids=…` | Full node JSON for a frame: sizes, auto-layout padding and gap, fills, strokes, radius, effects, text styles, bound variables, mode overrides, component names. | `file_content:read` |
| `GET /v1/files/:key?depth=3` | Pages, sections and top-level frames (used by `--list`). | `file_content:read` |
| `GET /v1/images/:key?ids=…&format=png&scale=2` | Rendered PNG (temporary URL; download right away). | `file_content:read` |
| `GET /v1/files/:key/variables/local` | Every variable collection with modes and values, **including remote (library) variables used in the file**. Enterprise, full members. | `file_variables:read` |

- **REST limits** (Dev/Full seat, Enterprise): Tier 1 (nodes, images) 20/min; limits follow the plan where the file lives. Source: https://help.figma.com/hc/en-us/articles/34963238552855
- Docs: https://developers.figma.com/docs/rest-api/file-endpoints · https://developers.figma.com/docs/rest-api/variables-endpoints

### 1.4 Code Connect: not adopted

Code Connect only changes what Dev Mode and `get_design_context` show (your component snippet instead of generated markup). It doesn't help value or style fidelity. Publishing writes into a shared design file, and mappings need upkeep while components change. Revisit if converting generated output keeps costing real time, other developers want Dev Mode snippets, or the components settle. Docs: https://developers.figma.com/docs/code-connect/template-files/ (Angular is supported through template files.)

---

## 2. The design store: `figma-pull.mjs` (Appendix A)

**Why a script and not MCP:** a script puts design data on disk without passing it through Claude's context. It runs unattended, checks versions cheaply, and leaves files the style test (and CI) can read. Section 9.1 compares the two in detail.

### 2.1 Finding the frames for a story

Jira links sometimes point at a frame (`?node-id=` in the URL) and sometimes only at the file or a page.
```bash
node scripts/figma-pull.mjs --list "<figma link from the story>"
```
```
# Orders project — version 1234567890, modified 2026-11-20T10:00:00Z
PAGE "Orders"  0:3
  SECTION "Story ABC-12 section"  0:5  https://www.figma.com/design/KEY/?node-id=0-5
    FRAME "Orders card" 448×161  1:1  https://www.figma.com/design/KEY/?node-id=1-1
    FRAME "Orders card / empty" 448×120  2:1  https://www.figma.com/design/KEY/?node-id=2-1
  FRAME "Orders list" 1440×900  3:1  https://www.figma.com/design/KEY/?node-id=3-1
```
Given a page or section link, it lists only that node's children. One call, a short text list. You (or Claude, with your guidance) pick the frames. **One story can have several frames** (states, sizes): add one screen entry per frame, all with the same `story`.

### 2.2 What gets stored

`design-specs/<screen>/`:

| File | Commit? | Purpose |
|---|---|---|
| `spec.txt` | yes | **What Claude reads.** One line per visible layer: size, position, sizing mode, auto-layout padding and gap, fill, border, radius, effects, text style. `=name` marks a bound Figma variable. The header has the binding report and modes. |
| `spec.json` | yes | Same data, structured. Read by the style test; in CI it's all the test needs. |
| `meta.json` | yes | File key, node, Figma URL, file version, frame hash, binding stats, modes, story/feature/release. |
| `changes.txt` | yes | The last design change found for this frame. |
| `history/<version>.spec.json` | optional | The spec as it was at a previous version (redundant if the store is committed; useful if it isn't). |
| `frame@2x.png` | no (gitignore) | The rendered frame, for `figma-compare.mjs`. Regenerated by a pull. |
| `node.json` | no (gitignore) | Full raw output, kept beside the compact form for debugging. Large. **Agents should not read it.** |

Store root: **`index.json` / `INDEX.md`** (every screen with story, feature, release, Figma link, version, last checked, last design change, % of fills bound) and **`CHANGES.md`** (append-only audit log, newest first).

Example `spec.txt`:
```
# orders-card — story ABC-12 — Figma KEY node 1:1 — version 1234567890, modified 2026-11-23T10:00:00Z
# units: CSS px; colors hex (@alpha); pad = top right bottom left; text = family weight size/lineHeight; "=name" = Figma variable bound to that value
# bound to variables: fills 50% (2/4) · text color 33% (1/3) · text style 33% (1/3) · spacing 40% (4/10) · radius 33% (1/3)
# modes: Primitives → Value (default); Semantic → Light (default)
Orders card  [FRAME 1:1] · 448×161 @0,0 · size fixed/hug · vertical pad 24 24 24 24 =spacing/lg gap 12 · bg #FFFFFF =color/surface/default
  Title  [TEXT 1:2] · 80×28 @24,24 · color #222222 · "Orders" Inter 700 24/27.6 =font/size/xl
  Body  [TEXT 1:3] · 260×18 @24,64 · color #555555 =color/text/secondary · "Three pending orders need review." Inter 400 16/18.4
  Actions  [FRAME 1:4] · 200×37 @24,100 · horizontal pad 0 0 0 0 gap 12
    Review  [INSTANCE of Button/Primary 1:5] · 76×35 @24,100 · horizontal pad 10 16 10 16 gap 0 · bg #0057B8 =color/brand/primary · radius 6 =radius/sm
      Label  [TEXT 1:6] · 44×15 @40,110 · color #FFFFFF · "Review" Inter 500 14/20
    Chip  [FRAME 1:7] · 48×25 @112,104 · bg #EEEEEE · radius 10 · effects 0 1 2 0 #000000 @0.2
```

### 2.3 Variables, modes and binding

- **Values come first.** Every value is the one the design states, bound or not. Raw values are normal input, not errors.
- **Names are labels.** If the token can read variables, bound values get `=name`, resolved through alias chains. Without `file_variables:read`, values still work and the header says names weren't read.
- **Modes are recorded.** Values resolve in each collection's default mode unless a frame sets a mode explicitly. The header and `meta.json` list which modes were used and whether one was set on the frame, so a future override shows up as a change. Layers with an override are marked `MODE OVERRIDE`.
- **Binding is reported, not judged:** the share of fills, text colors, text styles, spacing and radii bound to variables. It tells you how much of a frame could ever be checked by token name.

### 2.4 Change detection while the design moves

| Situation | API calls | Result |
|---|---|---|
| File unchanged since last pull | 1 (`/meta`, per file) | `file unchanged`, nothing written |
| File changed, but not this frame | +1 (`/nodes`) | `file changed, frame unchanged`; version recorded; no image fetched |
| This frame changed | +2 (`/nodes`, `/images`) + variables once per file | `DESIGN CHANGED`; `changes.txt` written; entry added to `CHANGES.md`; previous spec saved to `history/` |

A whole-project file changes often. The frame hash keeps unrelated edits from triggering re-renders or false alarms. Change lines show only what changed:
```
## 2026-11-30 23:17 · orders-card · ABC-12 · version 1234567890 → 1234567999
~ changed Orders card/Actions/Review [1:5]: layout.padding [10,16,10,16] → [12,16,10,16]
+ added   Orders card/Actions/Badge [1:9]: Badge  [FRAME 1:9] · 20×20 @170,104 · bg #C80000 · radius 4
```
Position-only shifts are summarized ("3 layer(s) only moved position") because one taller element moves everything below it. If the frame changed in a way the spec doesn't capture (an icon's vector, an image), the log says so and you check the picture.

**When to pull:** at the start of a story, before opening the PR, and whenever someone says the design changed. If a pull reports a change mid-story, it's visible in the output, in `changes.txt`, and in the PR diff of `design-specs/`.

### 2.5 Run

```bash
FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs --story ABC-123    # all screens for one story
FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs                    # everything (cheap if nothing changed)
FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs --only order-card --force
FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs --list "<figma link>"
```
`.gitignore`:
```
design-specs/**/node.json
design-specs/**/*.png
.visual-fidelity/
```
Committing unreleased design values to the app repo is usually fine for an internal repo, but follow your team's policy.

---

## 3. Letting the agent see the running app

| Tool | Install | Use it for |
|---|---|---|
| **Playwright CLI** (Microsoft) | `npm i -g @playwright/cli@latest`, then `playwright-cli install --skills` | Token-efficient browser control: `open`, `screenshot --filename=x.png`, element screenshots. https://github.com/microsoft/playwright-cli |
| **Chrome DevTools MCP** (Google) | `claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest` (Node ≥ 20.19, Chrome) | Computed styles, box model, console, performance. https://github.com/ChromeDevTools/chrome-devtools-mcp |
| Playwright MCP | `claude mcp add playwright -- npx @playwright/mcp@latest` | Same idea, but screenshots come back inline (more tokens). Prefer the CLI. |

---

## 4. Side-by-side Figma vs. app (`figma-compare.mjs`, Appendix B)

Uses the stored `frame@2x.png` (or a hand-exported `figmaImage`). For each screen it opens the app at the frame's width and 2x density with animations frozen and fonts loaded, screenshots the page or one component (`selector`), and diffs the two (ignoring anti-aliasing). It reports size mismatches and groups differing pixels into numbered regions.

**Outputs (`.visual-fidelity/`):**
- `<screen>/side-by-side.png`: **Figma | App | Diff** with numbered red boxes. Read this first.
- `<screen>/region-N.png`: zoomed Figma | App | Diff crop of each region. Agents read these, not full-size images.
- `figma.png`, `impl.png`, `diff.png`, `summary.json` (for agents), and `report.html` (for you: side by side / overlay with opacity / swipe / diff).

```bash
npm i -D @playwright/test pngjs pixelmatch && npx playwright install chromium   # or --channel chrome
node scripts/figma-compare.mjs --only order-card
node scripts/figma-compare.mjs --fail-over 5     # optional: exit 1 if any screen > 5% different
```

**Making comparisons meaningful (Angular):**
- **Same data as the mock:** a dev-only fixture (`?fixture=figma`, a dev `HttpInterceptor`, or MSW) returning the mock's text and row counts.
- **Component-level beats page-level:** a dev-only gallery route (or Storybook story) rendering each state the story's frames show.
- **Fonts:** the app loads the same font files as Figma, which keeps differences down. Figma still renders text slightly differently from Chrome; expect a few percent of noise and look at regions and size mismatches.
- **Angular CDK:** overlays render in the CDK overlay container outside the component host, so screenshot the page for menus and dialogs. For virtual scroll (`cdk-virtual-scroll-viewport`), set the viewport height to the frame's height, since only visible rows render. Wait for rows (`waitFor`) before capturing.
- **Animations:** the scripts disable CSS animations and transitions and set `reducedMotion`; `@angular/animations` users can provide `provideNoopAnimations()` in a test configuration.

**Alternatives** (for reference): uiMatch (`@uimatch/cli`, experimental Figma-vs-implementation CLI with a fidelity score), `@storybook/addon-designs` (Figma frame beside each story; no diff), storybook-addon-figma-sync (React-only docs), Applitools Eyes Figma plugin (commercial). Browser extensions like Floto Design Diff, Uiprobe or Pixelay send design data to third parties; check policy before using them on internal screens.

---

## 5. Style test: computed CSS vs. stored design values (`figma-styles.spec.ts`, Appendix C)

Playwright can assert computed CSS (`await expect(locator).toHaveCSS('padding-top', '10px')`). Writing these by hand doesn't scale and goes stale. The included test **generates the expected values from the stored spec.** You maintain only a map of Figma layer → CSS selector (`elements` in the config). Claude can write it from `spec.txt` paths.

**What it checks** (only what the design states explicitly):

| Design | Computed CSS |
|---|---|
| Solid fill on a frame / on text | `background-color` / `color` (±2 per RGB channel) |
| Auto-layout padding and gap | `padding-*`, `column-gap` (horizontal) or `row-gap` (vertical) |
| Corner radius (uniform or per corner) | `border-*-radius` |
| Stroke | `border-top-width`, `border-top-color` |
| Fixed width / height | rendered width / height (hug and fill aren't checked) |
| Text style | `font-size`, `font-weight`, `line-height`, `letter-spacing`, `font-family` (contains) |
| Opacity | `opacity` |

Pixel values allow ±0.5px by default (`styleTolerancePx`).

**Values decide pass/fail.** A bound variable's name only appears as a label in the message, so raw values in the design and literal values in the code are both handled:
```
Actions/Review (button): padding-top expected 10px, got 12px
Actions/Review (button): border-top-left-radius expected 6px [radius/sm], got 2px
Chip (.chip): background-color expected rgba(238, 238, 238, 1), got rgba(204, 221, 238, 1)
Orders card (#card): row-gap expected 12px, got "normal"
Title (h2): line-height expected 27.6px, got "normal"
```
The same results go to `.visual-fidelity/styles/<screen>.json`, with the Figma version and the variable names per element.

**Run:** `npx playwright test e2e/figma-styles.spec.ts` (or `-g "<screen>"`). It needs the app running and the stored specs. **No Figma token**, so it runs in CI from the committed `design-specs/`.

**Reading results:**
- `row-gap` / `column-gap` "normal": the spacing is done with margins. Switch the container to `gap` (it matches auto-layout) or `skip` it.
- `line-height` "normal": no explicit line-height. Figma always has one; set it.
- **Mapping keys:** a node ID (`"120:4610"`), a full layer path, or a path suffix (`"Actions/Review"`). `"props"` limits the checks; `"skip"` drops some. For example, Figma puts text color on a child Label layer while CSS sets it on the `<button>`: map `Review/Label` to the button with `props: ["color", "font-size"]`.

**Limits:** it needs a real browser (jsdom can't compute layout). It checks values, not layout; that's the side-by-side's job. Map what matters, not every layer. Mixed-style text checks only the base style. Gradients, images and shadows aren't asserted; shadows are listed in `spec.txt`.

---

## 6. Visual regression tests (app vs. approved app)

```ts
// playwright.config.ts (excerpt)
export default defineConfig({
  testDir: 'e2e',
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}', // no platform suffix: always generate in Docker
  use: { baseURL: 'http://localhost:4200', viewport: { width: 1440, height: 900 } },
  expect: { toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.002, threshold: 0.15, stylePath: './e2e/screenshot.css' } },
  webServer: { command: 'npm run start -- --configuration=visual', url: 'http://localhost:4200', reuseExistingServer: true },
});
```
```ts
test('orders list', async ({ page }) => {
  await page.goto('/orders?fixture=figma');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('app-orders-list')).toHaveScreenshot('orders-list.png', { mask: [page.getByTestId('last-updated')] });
});
```
```css
/* e2e/screenshot.css */
*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
[data-vrt-hide] { visibility: hidden !important; }
```
- **Generate and compare baselines in the Playwright Docker image** matching your `@playwright/test` version (`mcr.microsoft.com/playwright:v1.xx.x-noble`), never macOS vs. Linux.
- Commit `__screenshots__`; mask volatile regions; use fixture data; don't fix flakiness by raising tolerances first.
- `npx playwright show-report` shows Expected / Actual / Diff with a slider; Claude can read the `*-actual.png`, `*-expected.png` and `*-diff.png` files in `test-results/`.
- **Update flow:** change → style test + side-by-side against the stored design → once right, `--update-snapshots` in Docker → review image diffs in the PR → merge.

Optional hosted review: Chromatic (Storybook-first), Percy, Applitools. They upload screenshots to their cloud, so check policy for internal apps. BackstopJS is free and self-hosted. Lost Pixel was archived in April 2026, so don't adopt it.

---

## 7. Agent workflow per story

1. **Frames:** from the Jira links; `--list` when a link has no `node-id`. Add screen entries with `story`.
2. **Pull:** `figma-pull --story <KEY>`. On `DESIGN CHANGED`, read `changes.txt` first.
3. **Read** `spec.txt` (+ the stored PNG if Claude needs to see it). Call `get_design_context` only for code hints on the component being built.
4. **Implement** with fixture data matching the mock; use the app's CSS custom property where one exists for a value.
5. **Style test → fix → repeat**, then **side-by-side → fix → repeat**.
6. **Stop** at a passing style test (or explained mismatches) and only anti-aliasing noise visually.
7. **PR** includes the `design-specs/` diff, so reviewers see the design values the work was built against.
8. **Regression baselines** updated in Docker once you approve.

**Drop-in skill:** Appendix D → `.claude/skills/figma-fidelity/SKILL.md`.

**CLAUDE.md snippet:**
```markdown
## UI work from Figma
- Figma frames come from the Jira story's links. Store them with `node scripts/figma-pull.mjs --story <KEY>` and read `design-specs/<screen>/spec.txt`. Never read node.json. Use Figma MCP get_design_context only for code hints on the component being built.
- Values decide; variable names in spec.txt are labels. Use the app's CSS custom property when one exists for a value.
- After visual changes: run the figma-fidelity skill (style test + side-by-side). Report what still differs.
- Never run --update-snapshots unless asked.
```

**Token-saving summary:** stored `spec.txt` instead of repeated MCP calls; style-test text before images; `region-N.png` crops, not full screenshots; Playwright CLI over Playwright MCP; install only the skills you use.

---

## 8. Access confirmed and decisions

### 8.1 Access (verified by running calls)

| Access | State | Used for |
|---|---|---|
| REST API, personal access token, read scopes incl. `file_variables:read` | Working | Pull: nodes, images, version metadata, variables (local and remote-used) |
| Figma MCP server (official, remote, OAuth) | Working | `get_design_context`, `get_screenshot`, `get_variable_defs`, `get_metadata`, `whoami` |
| Design-to-code skill (single copy) | Working | Implementation workflow |
| Code Connect | Available, not adopted | — |
| Team project/folder listing endpoints | Not available (different scope) | Not needed: work starts from file and node links |

Before building, make one call with the current token to confirm it still has `file_variables:read`; scopes can change when a token is replaced.

### 8.2 Decisions this doc follows

- **Value-based checks first.** No mapping between design names and code names is needed. Raw values on either side are handled. It catches what a person would see.
- **No mode awareness needed.** The app has one fixed appearance. Values resolve in default modes unless a frame overrides, and the pull records the mode so an override would show as a change.
- **Design binding is reported, never enforced.** Enforcing tokens is a code-side matter (for example stylelint with `stylelint-declaration-strict-value`), separate and optional.
- **No Figma token in CI for now.** The regression gate uses no Figma data. The style test reads committed specs. If automatic refresh is ever wanted:
  - use a separate token with only the pull's read scopes (`file_content:read`, `file_metadata:read`, `file_variables:read`);
  - prefer an admin-issued plan access token (beta) over a personal one;
  - record the token's expiry;
  - keep it out of the repo and logs;
  - confirm CI runners can reach `api.figma.com`.

### 8.3 Optional later layer: token-name check

Build it only if value checks keep missing drift (for example literal values in code where a token exists).
- **Naming rule as configuration:** `{ "prefix": "--app-", "separator": "-", "overrides": { "color/brand/primary": "--app-brand" } }`. Figma `/` becomes the separator.
- **Code side:** the CSS custom properties the running app actually exposes. Collect them from the page's stylesheets in the Playwright test (`document.styleSheets` rules declaring `--*`), or from the built CSS. Compare against those names, not against every Figma variable.
- **Per bound value**, the result is one of:
  - (a) the element uses the expected custom property;
  - (b) a literal with the right value ("token available, literal used": the drift this layer exists to catch);
  - (c) the expected custom property doesn't exist in code (no code counterpart; report, don't fail).
- **Reading which custom property an element uses** needs the authored style, not the computed one. The practical route is to scan the component's stylesheet source for the property, or check that the token's computed value equals the element's value as a proxy.
- The stored spec already has what this layer needs: `tokens` per element in `spec.json`.

---

## 9. Answers to the open questions

### 9.1 Is a REST pull worth building alongside `get_variable_defs` and `get_design_context`?

**Yes. They do different jobs, and the pull is already built (Appendix A, ~400 lines, no dependencies).**

| Need | MCP tools | REST pull |
|---|---|---|
| Code hints for the component being built | **`get_design_context`** (the only source) | — |
| Look at one frame once | `get_variable_defs`, `get_screenshot` | `spec.txt` + PNG if already stored |
| Context cost | Every result enters Claude's context | Zero until Claude reads a small file |
| Unattended / repeatable | No (interactive OAuth) | Yes |
| Whole-file variables with collections and modes | No (per selection) | Yes, one call per file |
| "Has the design changed?" | Not directly | One cheap call; frame-level diff |
| Data for the style test and CI | No | Yes (`spec.json`, committed) |
| Daily limit | 600 calls/day | REST tiers, and most runs cost 1 call |

Rule of thumb: **REST stores, MCP explains.** Once a frame is stored, Claude reads `spec.txt` instead of calling `get_variable_defs`, and calls `get_design_context` only while writing the component.

### 9.2 Store, index and audit

Implemented as follows (section 2):
- **Full output beside compact:** `node.json` (raw, local) beside `spec.txt`/`spec.json` (compact, committed).
- **Change detection while the design moves:** version check → frame hash → spec diff. Unrelated edits elsewhere in a whole-project file don't trigger anything. Real changes produce `changes.txt`, a `CHANGES.md` entry, and a `history/` snapshot.
- **One indexed location:** `design-specs/` with `index.json` / `INDEX.md`. Story, feature and release come from the config; Figma link, versions, dates and binding % come from the pull.
- **Audit trail:** commit the text files with each story. Git history then shows which design values each change was built against, and PRs show design changes as diffs. `CHANGES.md` is the readable summary; the history folder matters only if the store isn't committed.
- A possible addition: a `--check` mode that writes nothing and exits non-zero if any frame changed, for a pre-PR hook. Not built yet.

### 9.3 Reference for token names when design-library file versions don't match package versions

**Don't use a design-library file as the reference.** Compare the two things that actually meet:
- **Design side:** the variables the story's design file uses, as resolved by `variables/local` on that file. It includes the remote (library) variables the file uses, so the names are exactly what the frames reference at that design version, whatever the library file's own version label says. The pull already stores them per element with the file version.
- **Code side:** the custom properties the running app exposes, which reflect whatever package version is installed.

Then:
- **Name matches, value matches:** good.
- **Name matches, value differs:** the installed package and the design's library have diverged. The value check already fails; the name explains why.
- **Name missing in code:** the installed package doesn't have that token, or the naming rule needs an override.

Record the installed design-token package version (from `package-lock.json`) in the style results when this layer is built, so drift can be traced to a package upgrade or a design update.

---

## 10. Install cheat sheet (work machine)

```bash
# Figma MCP (remote) + only the design-to-code skill
claude mcp add --transport http figma https://mcp.figma.com/mcp
npx -y skills add figma/mcp-server-guide --skill figma-implement-design --agent claude-code

# Playwright CLI + its skill; Chrome DevTools MCP
npm i -g @playwright/cli@latest && playwright-cli install --skills
claude mcp add chrome-devtools -- npx -y chrome-devtools-mcp@latest

# In the Angular repo
npm i -D @playwright/test pngjs pixelmatch
npx playwright install chromium          # or use --channel chrome / use: { channel: 'chrome' }
mkdir -p scripts e2e .claude/skills/figma-fidelity design-specs
# Appendix A -> scripts/figma-pull.mjs
# Appendix B -> scripts/figma-compare.mjs
# Appendix C -> e2e/figma-styles.spec.ts
# Appendix D -> .claude/skills/figma-fidelity/SKILL.md
# Appendix E -> visual-fidelity.json (edit for your screens)
printf "design-specs/**/node.json\ndesign-specs/**/*.png\n.visual-fidelity/\n" >> .gitignore
export FIGMA_TOKEN=figd_xxx              # your shell or secrets manager; never commit it
```
Node 18+ (the scripts use built-in `fetch`). `figma-pull.mjs` has no npm dependencies.

**Tested:** all scripts were run end to end against a mock Figma API (frames, variables with aliases and two collections, file listing, changing versions) and a sample page with deliberate differences:
- Pull: new frame, file unchanged (1 call), file changed but frame unchanged (2 calls, no image), frame changed (correct change lines, `CHANGES.md`, history).
- `--list` for a file and for a section link.
- Compare: found the size mismatch and the differing region.
- Style test: ran with no Figma token and listed each wrong property, with variable names on bound values.

---

## Sources

- Figma MCP tools: https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts
- Figma MCP rate limits: https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/
- Figma MCP server guide: https://github.com/figma/mcp-server-guide
- Implement-design skill: https://developers.figma.com/docs/figma-mcp-server/skill-figma-implement-design
- REST file endpoints: https://developers.figma.com/docs/rest-api/file-endpoints
- REST variables endpoints: https://developers.figma.com/docs/rest-api/variables-endpoints
- REST rate limits: https://help.figma.com/hc/en-us/articles/34963238552855
- Plan access tokens (beta): https://developers.figma.com/docs/rest-api/plan-access-tokens/
- Code Connect template files: https://developers.figma.com/docs/code-connect/template-files/
- Playwright CLI: https://github.com/microsoft/playwright-cli
- Chrome DevTools MCP: https://github.com/ChromeDevTools/chrome-devtools-mcp
- uiMatch: https://dev.to/kosaki08/uimatch-figma-to-implementation-visual-diff-with-playwright-and-ci-1819
- Storybook addon-designs: https://github.com/storybookjs/addon-designs
- Applitools Figma plugin: https://applitools.com/docs/eyes/integrations/design-validation/figma-plugin
- Playwright visual testing stability practices: https://argos-ci.com/blog/playwright-visual-regression-testing-ci
- Lost Pixel sunset: https://argos-ci.com/blog/lost-pixel-alternatives
- stylelint-declaration-strict-value: https://github.com/AndyOGo/stylelint-declaration-strict-value

---

## Appendix A: `scripts/figma-pull.mjs`

```js
#!/usr/bin/env node
/**
 * figma-pull.mjs — pull Figma design data to disk ONCE, so agents read small local files
 * instead of spending context and MCP calls on every look. REST API only; no MCP calls.
 *
 * For each screen in visual-fidelity.json it writes <storeDir>/<screen>/  (default storeDir: design-specs/)
 *   spec.txt        compact, one line per layer, variable names next to values — what agents read
 *   spec.json       the same data, structured — used by the Playwright style test (and in CI)
 *   meta.json       file key, node, file version, frame hash, binding stats, modes, story metadata
 *   changes.txt     what changed in this frame at the last pull that found a change
 *   frame@2x.png    the frame rendered by Figma — used by figma-compare.mjs
 *   node.json       raw Figma node JSON (large; full output kept for reference — agents should not read it)
 *   history/<version>.spec.json   previous specs, one per Figma version that changed this frame
 * and, at the store root:
 *   index.json / INDEX.md   every screen with story, feature, release, Figma link, version, pulled date, binding %
 *   CHANGES.md              append-only log of design changes found by pulls (the audit trail)
 *
 * Cost per run: one cheap version call per Figma file. If the file is unchanged, nothing else is fetched.
 * If the file changed, each screen's frame JSON is fetched; the image is re-rendered only when that
 * frame actually changed (whole-file edits elsewhere don't count).
 *
 * Token scopes: file_content:read, file_metadata:read; file_variables:read for variable names (optional).
 * Node 18+, no npm dependencies.
 *
 * Usage:
 *   FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs [config] [--only a,b] [--story ABC-123] [--force]
 *   FIGMA_TOKEN=figd_xxx node scripts/figma-pull.mjs --list <figma URL or file key>   # find frames for a story
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const has = (n) => argv.includes(n);
const API = process.env.FIGMA_API_BASE || 'https://api.figma.com';   // override only for proxies/mocks
const token = process.env.FIGMA_TOKEN;
if (!token) { console.error('Set FIGMA_TOKEN (Figma personal access token).'); process.exit(2); }

async function api(p, { optional = false } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(API + p, { headers: { 'X-Figma-Token': token } });
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 2000 * 2 ** attempt;
      console.log(`  rate limited, waiting ${Math.round(wait / 1000)}s`);
      await new Promise(r => setTimeout(r, wait)); continue;
    }
    if (!res.ok) { if (optional) return null; throw new Error(`Figma API ${res.status} ${p}: ${(await res.text()).slice(0, 300)}`); }
    return res;
  }
  throw new Error(`Figma API still rate limited: ${p}`);
}

function parseFigma(ref, fallbackKey) {
  if (/^https?:/.test(ref)) {
    const u = new URL(ref);
    const parts = u.pathname.split('/').filter(Boolean);
    const bi = parts.indexOf('branch');
    const key = bi >= 0 ? parts[bi + 1] : parts[1];
    const node = (u.searchParams.get('node-id') || '').replace('-', ':') || null;
    return { key, node };
  }
  const m = ref.match(/^([^:]+):(\d+[:-]\d+)$/);
  if (m) return { key: m[1], node: m[2].replace('-', ':') };
  if (/^\d+[:-]\d+$/.test(ref)) {
    if (!fallbackKey) throw new Error(`No file key for node ${ref}; set figmaFileKey in the config`);
    return { key: fallbackKey, node: ref.replace('-', ':') };
  }
  return { key: ref, node: null };                       // bare file key (for --list)
}
const nodeUrl = (key, id) => `https://www.figma.com/design/${key}/?node-id=${id.replace(':', '-')}`;

// ---------- --list: find frames when a Jira link points only at the file or a page ----------
if (has('--list')) {
  const ref = flag('--list');
  let cfgKey; try { cfgKey = JSON.parse(await fs.readFile('visual-fidelity.json', 'utf8')).figmaFileKey; } catch {}
  const { key, node } = parseFigma(ref, cfgKey);
  const out = [];
  const line = (n, depth) => {
    const b = n.absoluteBoundingBox;
    out.push(`${'  '.repeat(depth)}${n.type} "${n.name}"${b ? ` ${Math.round(b.width)}×${Math.round(b.height)}` : ''}  ${n.id}  ${nodeUrl(key, n.id)}`);
  };
  if (node) {
    const r = await (await api(`/v1/files/${key}/nodes?ids=${encodeURIComponent(node)}&depth=2`)).json();
    const d = r.nodes?.[node]?.document;
    if (!d) throw new Error(`node ${node} not found`);
    line(d, 0); for (const c of d.children || []) { line(c, 1); for (const g of (c.type === 'SECTION' ? c.children || [] : [])) line(g, 2); }
  } else {
    const r = await (await api(`/v1/files/${key}?depth=3`)).json();
    out.push(`# ${r.name} — version ${r.version}, modified ${r.lastModified}`);
    for (const page of r.document.children || []) {
      out.push(`PAGE "${page.name}"  ${page.id}`);
      for (const c of page.children || []) {
        if (!['FRAME', 'SECTION', 'COMPONENT', 'COMPONENT_SET', 'GROUP'].includes(c.type)) continue;
        line(c, 1);
        if (c.type === 'SECTION') for (const g of c.children || []) if (['FRAME', 'COMPONENT', 'COMPONENT_SET'].includes(g.type)) line(g, 2);
      }
    }
  }
  console.log(out.join('\n'));
  process.exit(0);
}

// ---------- config ----------
const configPath = argv.find((a, i) => !a.startsWith('--') && !(argv[i - 1] || '').startsWith('--')) || 'visual-fidelity.json';
const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
const store = path.resolve(config.storeDir || 'design-specs');
const only = flag('--only')?.split(',');
const story = flag('--story');
const scale = config.scale ?? 2;

// ---------- variables: id -> { name, collection, mode, value } in the default (or explicitly set) mode ----------
const r2 = (n) => Math.round(n * 100) / 100;
const hex = (c, opacity = 1) => {
  const a = r2((c.a ?? 1) * opacity);
  const h = [c.r, c.g, c.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  return a < 1 ? `#${h} @${a}` : `#${h}`;
};
async function loadVariables(key) {
  const res = await api(`/v1/files/${key}/variables/local`, { optional: true });
  if (!res) return null;                                  // no scope / not available: values still work, names omitted
  const { meta } = await res.json();
  const vars = new Map();
  for (const [k, v] of Object.entries(meta.variables || {})) { vars.set(k, v); vars.set(v.id, v); }
  return { vars, collections: meta.variableCollections || {} };
}
function describeVar(V, id, modeFor) {
  const v = V?.vars.get(id);
  if (!v) return null;
  const col = V.collections[v.variableCollectionId];
  const modeId = modeFor(v.variableCollectionId) || col?.defaultModeId;
  const modeName = col?.modes?.find(m => m.modeId === modeId)?.name;
  let val = v.valuesByMode?.[modeId], hops = 0;
  while (val && val.type === 'VARIABLE_ALIAS' && hops++ < 10) {   // follow alias chains
    const t = V.vars.get(val.id); if (!t) break;
    const tc = V.collections[t.variableCollectionId];
    val = t.valuesByMode?.[modeFor(t.variableCollectionId) || tc?.defaultModeId];
  }
  const shown = val && typeof val === 'object' && 'r' in val ? hex(val) : val;
  return { name: v.name, collection: col?.name, mode: modeName, explicitMode: !!modeFor(v.variableCollectionId), value: shown };
}

// ---------- Figma node -> compact spec (values as the design states them; variable names as labels) ----------
const solid = (paints = []) => paints.find(p => p.visible !== false && p.type === 'SOLID');
const firstAlias = (x) => (Array.isArray(x) ? x[0] : x)?.id;
const CORNERS = { topLeftRadius: 'border-top-left-radius', topRightRadius: 'border-top-right-radius', bottomRightRadius: 'border-bottom-right-radius', bottomLeftRadius: 'border-bottom-left-radius' };
const PADS = { paddingTop: 'padding-top', paddingRight: 'padding-right', paddingBottom: 'padding-bottom', paddingLeft: 'padding-left' };
const TEXTVARS = { fontSize: 'font-size', fontWeight: 'font-weight', lineHeight: 'line-height', letterSpacing: 'letter-spacing', fontFamily: 'font-family' };

function toSpec(root, components, V) {
  const ox = root.absoluteBoundingBox.x, oy = root.absoluteBoundingBox.y;
  const nodes = [], modesUsed = new Map();
  const binding = { fills: [0, 0], textColor: [0, 0], textStyle: [0, 0], spacing: [0, 0], radius: [0, 0] };   // [bound, total]
  (function walk(n, parentPath, depth, modeStack) {
    if (n.visible === false) return;
    const modes = n.explicitVariableModes ? { ...modeStack, ...n.explicitVariableModes } : modeStack;
    const modeFor = (colId) => modes[colId];
    const p = depth === 0 ? n.name : `${parentPath}/${n.name}`;
    const b = n.absoluteBoundingBox;
    const s = { id: n.id, name: n.name, type: n.type, path: p, depth };
    if (b) Object.assign(s, { x: r2(b.x - ox), y: r2(b.y - oy), w: r2(b.width), h: r2(b.height) });
    if (n.type === 'INSTANCE' && components?.[n.componentId]) s.component = components[n.componentId].name;
    if (n.layoutSizingHorizontal) s.sizing = { h: n.layoutSizingHorizontal, v: n.layoutSizingVertical };
    if (n.explicitVariableModes) s.modeOverride = true;
    const tokens = {};
    const label = (cssProp, alias) => {
      const d = alias && describeVar(V, alias, modeFor);
      if (d) { tokens[cssProp] = d.name; modesUsed.set(`${d.collection} → ${d.mode}${d.explicitMode ? ' (set on frame)' : ' (default)'}`, true); }
      else if (alias) tokens[cssProp] = `(variable ${alias})`;   // bound, name not readable
    };
    const bv = n.boundVariables || {};
    if (n.layoutMode && n.layoutMode !== 'NONE') {
      s.layout = { mode: n.layoutMode, padding: [n.paddingTop || 0, n.paddingRight || 0, n.paddingBottom || 0, n.paddingLeft || 0], gap: n.itemSpacing || 0 };
      if (n.primaryAxisAlignItems) s.layout.main = n.primaryAxisAlignItems;
      if (n.counterAxisAlignItems) s.layout.cross = n.counterAxisAlignItems;
      if (n.layoutWrap === 'WRAP') s.layout.wrap = true;
      for (const [k, css] of Object.entries(PADS)) if (n[k]) { binding.spacing[1]++; if (bv[k]) { binding.spacing[0]++; label(css, firstAlias(bv[k])); } }
      if (n.itemSpacing) { binding.spacing[1]++; if (bv.itemSpacing) { binding.spacing[0]++; label('gap', firstAlias(bv.itemSpacing)); } }
    }
    const fIdx = (n.fills || []).findIndex(p => p.visible !== false && p.type === 'SOLID');
    if (fIdx >= 0) {
      const f = n.fills[fIdx];
      s.fill = hex(f.color, f.opacity ?? 1);
      const alias = f.boundVariables?.color?.id || firstAlias(bv.fills);
      const bucket = n.type === 'TEXT' ? binding.textColor : binding.fills;
      bucket[1]++; if (alias) bucket[0]++;
      label(n.type === 'TEXT' ? 'color' : 'background-color', alias);
    }
    if (n.fills?.some(p => p.visible !== false && p.type !== 'SOLID')) s.fillOther = n.fills.filter(p => p.visible !== false && p.type !== 'SOLID').map(p => p.type);
    const st = solid(n.strokes);
    if (st && n.strokeWeight) {
      s.stroke = { color: hex(st.color, st.opacity ?? 1), weight: n.strokeWeight, align: n.strokeAlign };
      label('border-top-color', st.boundVariables?.color?.id || firstAlias(bv.strokes));
      if (bv.strokeWeight) label('border-top-width', firstAlias(bv.strokeWeight));
    }
    if (n.rectangleCornerRadii) s.radius = n.rectangleCornerRadii;
    else if (n.cornerRadius) s.radius = n.cornerRadius;
    if (s.radius) {
      binding.radius[1]++;
      const bound = Object.keys(CORNERS).filter(k => bv[k]);
      if (bound.length) { binding.radius[0]++; for (const k of bound) label(CORNERS[k], firstAlias(bv[k])); }
    }
    if (n.opacity !== undefined && n.opacity < 1) s.opacity = r2(n.opacity);
    const fx = (n.effects || []).filter(e => e.visible !== false);
    if (fx.length) s.effects = fx.map(e => e.type.includes('SHADOW') ? `${e.type === 'INNER_SHADOW' ? 'inset ' : ''}${e.offset?.x ?? 0} ${e.offset?.y ?? 0} ${e.radius ?? 0} ${e.spread ?? 0} ${e.color ? hex(e.color) : ''}`.trim() : `${e.type} ${e.radius ?? ''}`.trim());
    if (n.type === 'TEXT') {
      const t = n.style || {};
      s.text = { chars: (n.characters || '').slice(0, 80), font: t.fontFamily, weight: t.fontWeight, size: t.fontSize, lineHeight: t.lineHeightPx ? r2(t.lineHeightPx) : undefined, letterSpacing: t.letterSpacing ? r2(t.letterSpacing) : 0 };
      if (t.textCase && t.textCase !== 'ORIGINAL') s.text.case = t.textCase;
      if (t.textAlignHorizontal && t.textAlignHorizontal !== 'LEFT') s.text.align = t.textAlignHorizontal;
      if (n.characterStyleOverrides?.some(x => x)) s.text.mixedStyles = true;
      binding.textStyle[1]++;
      const tb = Object.keys(TEXTVARS).filter(k => bv[k]);
      if (tb.length) { binding.textStyle[0]++; for (const k of tb) label(TEXTVARS[k], firstAlias(bv[k])); }
    }
    if (Object.keys(tokens).length) s.tokens = tokens;
    nodes.push(s);
    for (const c of n.children || []) walk(c, p, depth + 1, modes);
  })(root, '', 0, {});
  const pct = ([a, t]) => (t ? `${Math.round(100 * a / t)}% (${a}/${t})` : 'n/a');
  return { nodes, modes: [...modesUsed.keys()], binding: Object.fromEntries(Object.entries(binding).map(([k, v]) => [k, pct(v)])) };
}

function specLine(s) {
  const t = s.tokens || {};
  const tok = (css) => (t[css] ? ` =${t[css]}` : '');
  const bits = [`${'  '.repeat(s.depth)}${s.name}  [${s.type === 'INSTANCE' && s.component ? `INSTANCE of ${s.component}` : s.type} ${s.id}]`];
  if (s.w !== undefined) bits.push(`${s.w}×${s.h} @${s.x},${s.y}`);
  if (s.sizing) bits.push(`size ${s.sizing.h.toLowerCase()}/${s.sizing.v.toLowerCase()}`);
  if (s.layout) {
    const padTok = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'].map(p => t[p]).filter(Boolean);
    bits.push(`${s.layout.mode.toLowerCase()} pad ${s.layout.padding.join(' ')}${padTok.length ? ` =${[...new Set(padTok)].join(',')}` : ''} gap ${s.layout.gap}${tok('gap')}${s.layout.main ? ` main ${s.layout.main.toLowerCase()}` : ''}${s.layout.cross ? ` cross ${s.layout.cross.toLowerCase()}` : ''}${s.layout.wrap ? ' wrap' : ''}`);
  }
  if (s.fill) bits.push(s.type === 'TEXT' ? `color ${s.fill}${tok('color')}` : `bg ${s.fill}${tok('background-color')}`);
  if (s.fillOther) bits.push(`fill ${s.fillOther.join('+').toLowerCase()}`);
  if (s.stroke) bits.push(`border ${s.stroke.weight} ${s.stroke.color}${tok('border-top-color')} ${String(s.stroke.align).toLowerCase()}`);
  if (s.radius) bits.push(`radius ${Array.isArray(s.radius) ? s.radius.join(' ') : s.radius}${tok('border-top-left-radius')}`);
  if (s.opacity !== undefined) bits.push(`opacity ${s.opacity}`);
  if (s.effects) bits.push(`effects ${s.effects.join(', ')}`);
  if (s.text) {
    const ts = ['font-size', 'font-weight', 'line-height', 'font-family'].map(p => t[p]).filter(Boolean);
    bits.push(`"${s.text.chars.replace(/\s+/g, ' ')}" ${s.text.font} ${s.text.weight} ${s.text.size}/${s.text.lineHeight ?? 'auto'}${s.text.letterSpacing ? ` ls ${s.text.letterSpacing}` : ''}${s.text.case ? ` ${s.text.case.toLowerCase()}` : ''}${s.text.align ? ` ${s.text.align.toLowerCase()}` : ''}${s.text.mixedStyles ? ' (mixed styles)' : ''}${ts.length ? ` =${[...new Set(ts)].join(',')}` : ''}`);
  }
  if (s.modeOverride) bits.push('MODE OVERRIDE');
  return bits.join(' · ');
}

// ---------- change audit ----------
const stable = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const frameHash = (doc) => crypto.createHash('sha256').update(stable(doc)).digest('hex').slice(0, 16);
function diffSpecs(oldNodes, newNodes) {
  const strip = ({ x, y, depth, ...rest }) => rest;                 // positions cascade; reported separately
  const o = new Map(oldNodes.map(n => [n.id, n])), m = new Map(newNodes.map(n => [n.id, n]));
  const lines = []; let moved = 0;
  for (const n of newNodes) {
    const prev = o.get(n.id);
    if (!prev) { lines.push(`+ added   ${n.path} [${n.id}]: ${specLine({ ...n, depth: 0 })}`); continue; }
    const a = strip(prev), b = strip(n);
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const changed = [...keys].filter(k => stable(a[k]) !== stable(b[k]));
    const fmt = (v) => (v === undefined ? '—' : typeof v === 'string' ? v : stable(v));
    const parts = changed.flatMap(k => (a[k] && b[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && typeof b[k] === 'object')
      ? [...new Set([...Object.keys(a[k]), ...Object.keys(b[k])])].filter(sk => stable(a[k][sk]) !== stable(b[k][sk])).map(sk => `${k}.${sk} ${fmt(a[k][sk])} → ${fmt(b[k][sk])}`)
      : [`${k} ${fmt(a[k])} → ${fmt(b[k])}`]);
    if (changed.length) lines.push(`~ changed ${n.path} [${n.id}]: ${parts.join('; ')}`);
    else if (prev.x !== n.x || prev.y !== n.y) moved++;
  }
  for (const n of oldNodes) if (!m.has(n.id)) lines.push(`- removed ${n.path} [${n.id}]`);
  if (moved) lines.push(`  (${moved} layer(s) only moved position)`);
  return lines;
}

// ---------- main ----------
const screens = config.screens.filter(s => s.figma && (!only || only.includes(s.name)) && (!story || [].concat(s.story || []).includes(story)));
if (!screens.length) { console.log('No matching screens with a "figma" reference.'); process.exit(0); }
await fs.mkdir(store, { recursive: true });
const indexPath = path.join(store, 'index.json');
let index = { screens: {} }; try { index = JSON.parse(await fs.readFile(indexPath, 'utf8')); } catch {}
const versions = {}, variables = {};
const changeLog = [];
let counts = { unchanged: 0, sameFrame: 0, changed: 0, new: 0, error: 0 };

for (const screen of screens) {
  const { key, node } = parseFigma(screen.figma, config.figmaFileKey);
  const dir = path.join(store, screen.name);
  process.stdout.write(`• ${screen.name} (${key} ${node}) … `);
  try {
    if (!node) throw new Error('figma reference has no node-id; use --list to find the frame');
    if (!(key in versions)) {
      const meta = await api(`/v1/files/${key}/meta`, { optional: true });
      versions[key] = meta ? (await meta.json()).file?.version : null;
    }
    let cached = null;
    try { cached = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8')); } catch {}
    const sameRef = cached && cached.nodeId === node && cached.fileKey === key && cached.scale === scale;
    if (!has('--force') && sameRef && versions[key] && cached.version === versions[key]) {
      console.log(`file unchanged (version ${cached.version})`); counts.unchanged++; continue;
    }
    const nodesRes = await (await api(`/v1/files/${key}/nodes?ids=${encodeURIComponent(node)}`)).json();
    const entry = nodesRes.nodes?.[node];
    if (!entry?.document) throw new Error(`node ${node} not found`);
    const hash = frameHash(entry.document);
    const storyMeta = { story: screen.story, feature: screen.feature, release: screen.release };
    if (!has('--force') && sameRef && cached.frameHash === hash) {
      // File changed somewhere else; this frame is identical. Record the new version, skip the image.
      Object.assign(cached, { version: nodesRes.version, lastModified: nodesRes.lastModified, checkedAt: new Date().toISOString(), ...storyMeta });
      await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify(cached, null, 2));
      index.screens[screen.name] = { ...index.screens[screen.name], ...storyMeta, version: cached.version, checkedAt: cached.checkedAt };
      console.log('file changed, frame unchanged'); counts.sameFrame++; continue;
    }
    if (!(key in variables)) variables[key] = await loadVariables(key);
    const spec = toSpec(entry.document, entry.components, variables[key]);
    const imgRes = await (await api(`/v1/images/${key}?ids=${encodeURIComponent(node)}&format=png&scale=${scale}`)).json();
    const url = imgRes.images?.[node];
    if (!url) throw new Error(`Figma did not render ${node}: ${JSON.stringify(imgRes).slice(0, 200)}`);
    const png = Buffer.from(await (await fetch(url)).arrayBuffer());   // image URLs expire; download now

    // Change audit against the previous spec, if any.
    let changeLines = null;
    if (sameRef) {
      try {
        const prev = JSON.parse(await fs.readFile(path.join(dir, 'spec.json'), 'utf8'));
        await fs.mkdir(path.join(dir, 'history'), { recursive: true });
        await fs.writeFile(path.join(dir, 'history', `${cached.version}.spec.json`), JSON.stringify(prev));
        changeLines = diffSpecs(prev.nodes, spec.nodes);
        if (!changeLines.length) changeLines = ['  (frame data changed in ways the spec does not capture, e.g. vectors or images — check the picture)'];
      } catch {}
    }

    const frameMeta = { fileKey: key, nodeId: node, figmaUrl: nodeUrl(key, node), scale, version: nodesRes.version, lastModified: nodesRes.lastModified, pulledAt: new Date().toISOString(), frameHash: hash, cssWidth: spec.nodes[0].w, cssHeight: spec.nodes[0].h, variablesRead: !!variables[key], binding: spec.binding, modes: spec.modes, ...storyMeta };
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, `frame@${scale}x.png`), png);
    await fs.writeFile(path.join(dir, 'node.json'), JSON.stringify(entry, null, 1));
    await fs.writeFile(path.join(dir, 'spec.json'), JSON.stringify({ screen: screen.name, ...frameMeta, nodes: spec.nodes }, null, 1));
    const head = [
      `# ${screen.name}${screen.story ? ` — story ${[].concat(screen.story).join(', ')}` : ''} — Figma ${key} node ${node} — version ${nodesRes.version}, modified ${nodesRes.lastModified}`,
      `# units: CSS px; colors hex (@alpha); pad = top right bottom left; text = family weight size/lineHeight; "=name" = Figma variable bound to that value`,
      `# bound to variables: fills ${spec.binding.fills} · text color ${spec.binding.textColor} · text style ${spec.binding.textStyle} · spacing ${spec.binding.spacing} · radius ${spec.binding.radius}${variables[key] ? '' : ' · (variable names not read: token lacks file_variables:read)'}`,
      `# modes: ${spec.modes.length ? spec.modes.join('; ') : 'none used'}`,
    ];
    await fs.writeFile(path.join(dir, 'spec.txt'), head.join('\n') + '\n' + spec.nodes.map(specLine).join('\n') + '\n');
    await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify(frameMeta, null, 2));
    if (changeLines) {
      const block = [`## ${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${screen.name}${screen.story ? ` · ${[].concat(screen.story).join(', ')}` : ''} · version ${cached.version} → ${nodesRes.version}`, ...changeLines].join('\n');
      await fs.writeFile(path.join(dir, 'changes.txt'), block + '\n');
      changeLog.push(block);
      counts.changed++; console.log(`DESIGN CHANGED (${changeLines.length} line(s)) — see ${path.relative(process.cwd(), path.join(dir, 'changes.txt'))}`);
    } else { counts.new++; console.log(`pulled ${spec.nodes.length} layers`); }
    index.screens[screen.name] = { ...storyMeta, figmaUrl: frameMeta.figmaUrl, version: frameMeta.version, lastModified: frameMeta.lastModified, pulledAt: frameMeta.pulledAt, checkedAt: frameMeta.pulledAt, binding: spec.binding, lastChange: changeLines ? frameMeta.pulledAt : index.screens[screen.name]?.lastChange };
  } catch (e) { console.log(`ERROR: ${e.message}`); counts.error++; process.exitCode = 1; }
}

// ---------- index + audit log ----------
await fs.writeFile(indexPath, JSON.stringify(index, null, 2));
const rows = Object.entries(index.screens).sort(([a], [b]) => a.localeCompare(b)).map(([n, s]) =>
  `| ${n} | ${[].concat(s.story || []).join(', ')} | ${s.feature || ''} | ${s.release || ''} | ${s.version || ''} | ${(s.checkedAt || '').slice(0, 10)} | ${(s.lastChange || '').slice(0, 10)} | ${s.binding?.fills?.split(' ')[0] || ''} | ${s.figmaUrl ? `[link](${s.figmaUrl})` : ''} |`);
await fs.writeFile(path.join(store, 'INDEX.md'), `# Design specs index\n\n| Screen | Story | Feature | Release | Figma version | Checked | Last design change | Fills bound | Figma |\n|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`);
if (changeLog.length) {
  const logPath = path.join(store, 'CHANGES.md');
  let old = '# Design changes found by figma-pull (newest first)\n';
  try { old = await fs.readFile(logPath, 'utf8'); } catch {}
  const [title, ...rest] = old.split('\n');
  await fs.writeFile(logPath, [title, '', ...changeLog.map(b => b + '\n'), ...rest].join('\n').replace(/\n{3,}/g, '\n\n'));
}
console.log(`\n${counts.new} new, ${counts.changed} changed, ${counts.sameFrame} frame unchanged, ${counts.unchanged} file unchanged, ${counts.error} error(s). Store: ${store}`);
```

## Appendix B: `scripts/figma-compare.mjs`

```js
#!/usr/bin/env node
/**
 * figma-compare.mjs — Figma vs. running app, side by side, for humans and agents.
 *
 * Run scripts/figma-pull.mjs first: it stores each Figma frame as design-specs/<screen>/frame@2x.png.
 * (Or give a screen a "figmaImage" path to a PNG exported by hand at the same scale.)
 *
 * For each screen in the config it:
 *   1. takes the cached Figma frame PNG,
 *   2. screenshots the same screen/component in the running app with Playwright,
 *      at the frame's width and the same pixel density,
 *   3. diffs the two with pixelmatch,
 *   4. writes figma.png, impl.png, diff.png, side-by-side.png, one zoomed crop per
 *      differing region, a summary.json for agents, and an HTML report for humans
 *      (side by side / overlay with opacity / swipe / diff).
 *
 * Install (in the Angular repo):
 *   npm i -D playwright pngjs pixelmatch       # or reuse @playwright/test if already a dev dep
 *   npx playwright install chromium             # or run with --channel chrome to use installed Chrome
 *
 * Usage:
 *   node scripts/figma-compare.mjs [config] [--only name1,name2] [--out dir] [--channel chrome] [--fail-over 5]
 *
 * Default config: visual-fidelity.json. Default output: .visual-fidelity/
 * Exits 0 unless --fail-over <percent> is given and a screen exceeds it.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

let chromium;
try { ({ chromium } = await import('playwright')); }
catch { ({ chromium } = await import('@playwright/test')); }

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const has = (name) => argv.includes(name);
const configPath = argv.find((a, i) => !a.startsWith('--') && !(argv[i - 1] || '').startsWith('--')) || 'visual-fidelity.json';
const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
const outDir = path.resolve(flag('--out') || config.outDir || '.visual-fidelity');
const cacheRoot = path.resolve(config.storeDir || 'design-specs');
const only = flag('--only')?.split(',');
const failOver = flag('--fail-over') !== undefined ? Number(flag('--fail-over')) : undefined;
const channel = flag('--channel') || config.channel;
const scale = config.scale ?? 2;            // Figma export scale == browser deviceScaleFactor

// ---------- helpers ----------
async function getFigmaPng(screen) {
  if (screen.figmaImage) {
    const buf = await fs.readFile(screen.figmaImage);
    const png = PNG.sync.read(buf);
    return { buf, cssWidth: Math.round(png.width / scale), cssHeight: Math.round(png.height / scale), source: screen.figmaImage };
  }
  const dir = path.join(cacheRoot, screen.name);
  let meta;
  try { meta = JSON.parse(await fs.readFile(path.join(dir, 'meta.json'), 'utf8')); }
  catch { throw new Error(`no cached Figma frame; run: node scripts/figma-pull.mjs --only ${screen.name}`); }
  if (meta.scale !== scale) throw new Error(`cached frame is @${meta.scale}x but config scale is ${scale}; re-run figma-pull --force`);
  const buf = await fs.readFile(path.join(dir, `frame@${scale}x.png`));
  return { buf, cssWidth: Math.round(meta.cssWidth), cssHeight: Math.round(meta.cssHeight), source: `figma:${meta.fileKey}:${meta.nodeId}`, lastModified: meta.lastModified };
}

const FREEZE_CSS = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}`;

async function captureImpl(browser, screen, fig) {
  const vw = screen.viewport?.width ?? fig.cssWidth;
  const vh = screen.viewport?.height ?? fig.cssHeight;
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: scale, reducedMotion: 'reduce', colorScheme: screen.colorScheme || 'light' });
  const page = await context.newPage();
  try {
    const url = new URL(screen.path || screen.url || '/', config.baseUrl).toString();
    await page.goto(url);   // 'load'; wait for real content below instead of network idle
    await page.locator(screen.waitFor || screen.selector || 'body').first().waitFor({ state: 'visible' });
    const hide = [...(config.hide || []), ...(screen.hide || [])];
    await page.addStyleTag({ content: FREEZE_CSS + (hide.length ? `${hide.join(',')}{visibility:hidden!important}` : '') });
    await page.evaluate(() => document.fonts.ready);
    if (screen.settleMs ?? config.settleMs) await page.waitForTimeout(screen.settleMs ?? config.settleMs);

    let buf;
    if (screen.selector) {
      const loc = page.locator(screen.selector).first();
      if (!(await loc.boundingBox())) throw new Error(`selector not visible: ${screen.selector}`);
      buf = await loc.screenshot({ animations: 'disabled', caret: 'hide' });
    } else {
      buf = await page.screenshot({ animations: 'disabled', caret: 'hide', fullPage: !!screen.fullPage });
    }
    return { buf, url };
  } finally { await context.close(); }
}

function padTo(png, w, h) {
  if (png.width === w && png.height === h) return png;
  const out = new PNG({ width: w, height: h });
  out.data.fill(255);                                   // white padding
  PNG.bitblt(png, out, 0, 0, png.width, png.height, 0, 0);
  return out;
}

/** Group differing pixels into regions: grid cells over a density, merged when adjacent, then
 *  tightened to the actual red pixels. Returns CSS-px boxes, largest first. */
function diffRegions(diffPng, cellCss = 16, minRatio = 0.004) {
  const cell = cellCss * scale, cols = Math.ceil(diffPng.width / cell), rows = Math.ceil(diffPng.height / cell), n = cols * rows;
  const counts = new Uint32Array(n), bx0 = new Int32Array(n).fill(1e9), by0 = new Int32Array(n).fill(1e9), bx1 = new Int32Array(n).fill(-1), by1 = new Int32Array(n).fill(-1);
  for (let y = 0; y < diffPng.height; y++) for (let x = 0; x < diffPng.width; x++) {
    const i = (y * diffPng.width + x) * 4;
    if (diffPng.data[i] === 255 && diffPng.data[i + 1] === 0 && diffPng.data[i + 2] === 0) {
      const c = Math.floor(y / cell) * cols + Math.floor(x / cell);
      counts[c]++; if (x < bx0[c]) bx0[c] = x; if (y < by0[c]) by0[c] = y; if (x > bx1[c]) bx1[c] = x; if (y > by1[c]) by1[c] = y;
    }
  }
  const hot = (c) => counts[c] / (cell * cell) >= minRatio;
  const seen = new Uint8Array(n), regions = [];
  for (let c = 0; c < n; c++) {
    if (seen[c] || !hot(c)) continue;
    let minX = 1e9, minY = 1e9, maxX = -1, maxY = -1, pixels = 0; const stack = [c]; seen[c] = 1;
    while (stack.length) {
      const k = stack.pop(), cx = k % cols, cy = Math.floor(k / cols);
      minX = Math.min(minX, bx0[k]); maxX = Math.max(maxX, bx1[k]); minY = Math.min(minY, by0[k]); maxY = Math.max(maxY, by1[k]); pixels += counts[k];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = cx + dx, ny = cy + dy, m = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[m] && hot(m)) { seen[m] = 1; stack.push(m); }
      }
    }
    const x = Math.floor(minX / scale), y = Math.floor(minY / scale);
    regions.push({ x, y, w: Math.ceil((maxX + 1) / scale) - x, h: Math.ceil((maxY + 1) / scale) - y, diffPixels: pixels });
  }
  return regions.sort((a, b) => b.diffPixels - a.diffPixels).slice(0, 12).map((r, i) => ({ id: i + 1, ...r }));
}

/** Render an HTML snippet to PNG with the same browser (no native image deps needed). */
async function renderHtml(browser, html, file, width) {
  const page = await browser.newPage({ viewport: { width, height: 200 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dataUri = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

function paneHtml(label, uri, wCss, hCss, boxes, crop, paneW) {
  // crop: CSS-px rect to show; boxes: numbered rectangles in CSS px. Image pixels are scale x CSS px.
  const k = paneW / crop.w;
  const boxHtml = boxes.map(b => `<div style="position:absolute;left:${(b.x - crop.x) * k}px;top:${(b.y - crop.y) * k}px;width:${b.w * k}px;height:${b.h * k}px;border:2px solid ${b.color};box-sizing:border-box">${b.label ? `<span style="position:absolute;top:-2px;left:-2px;background:${b.color};color:#fff;font:bold 12px sans-serif;padding:0 4px">${b.label}</span>` : ''}</div>`).join('');
  return `<div style="display:inline-block;vertical-align:top;margin:0 8px">
    <div style="font:600 14px sans-serif;margin:4px 0">${esc(label)}</div>
    <div style="position:relative;width:${paneW}px;height:${crop.h * k}px;overflow:hidden;outline:1px solid #bbb;background:#fff">
      <img src="${uri}" style="position:absolute;left:${-crop.x * k}px;top:${-crop.y * k}px;width:${wCss * k}px;height:${hCss * k}px">${boxHtml}
    </div></div>`;
}

// ---------- main ----------
await fs.mkdir(outDir, { recursive: true });
const browser = await chromium.launch(channel ? { channel } : {});
const results = [];
try {
  for (const screen of config.screens) {
    if (only && !only.includes(screen.name)) continue;
    const dir = path.join(outDir, screen.name);
    await fs.mkdir(dir, { recursive: true });
    process.stdout.write(`• ${screen.name} … `);
    try {
      const fig = await getFigmaPng(screen);
      const impl = await captureImpl(browser, screen, fig);
      let a = PNG.sync.read(fig.buf), b = PNG.sync.read(impl.buf);
      const sizeMismatch = a.width !== b.width || a.height !== b.height
        ? { figmaCss: [a.width / scale, a.height / scale], implCss: [b.width / scale, b.height / scale] } : null;
      const W = Math.max(a.width, b.width), H = Math.max(a.height, b.height);
      a = padTo(a, W, H); b = padTo(b, W, H);
      await fs.writeFile(path.join(dir, 'figma.png'), PNG.sync.write(a));
      await fs.writeFile(path.join(dir, 'impl.png'), PNG.sync.write(b));

      const diff = new PNG({ width: W, height: H });
      const diffPixels = pixelmatch(a.data, b.data, diff.data, W, H, {
        threshold: screen.threshold ?? config.threshold ?? 0.1, includeAA: false, alpha: 0.15, diffColor: [255, 0, 0], aaColor: [255, 210, 0],
      });
      await fs.writeFile(path.join(dir, 'diff.png'), PNG.sync.write(diff));
      const mismatchPct = +(100 * diffPixels / (W * H)).toFixed(2);
      const regions = diffRegions(diff);
      const wCss = W / scale, hCss = H / scale;

      // Side-by-side overview: Figma | App | Diff, numbered regions in red.
      const boxes = regions.map(r => ({ ...r, color: '#e00', label: String(r.id) }));
      const uris = { f: dataUri(PNG.sync.write(a)), i: dataUri(PNG.sync.write(b)), d: dataUri(PNG.sync.write(diff)) };
      const paneW = Math.min(wCss, 560);
      const full = { x: 0, y: 0, w: wCss, h: hCss };
      const header = `<div style="font:600 16px sans-serif;margin:8px">${esc(screen.name)} — ${mismatchPct}% pixels differ${sizeMismatch ? ` — SIZE MISMATCH figma ${sizeMismatch.figmaCss.join('×')} vs app ${sizeMismatch.implCss.join('×')}` : ''}</div>`;
      await renderHtml(browser, `<body style="margin:0 0 12px;background:#f4f4f4">${header}<div style="white-space:nowrap">${paneHtml('Figma', uris.f, wCss, hCss, boxes, full, paneW)}${paneHtml('App', uris.i, wCss, hCss, boxes, full, paneW)}${paneHtml('Diff (red = differs)', uris.d, wCss, hCss, boxes, full, paneW)}</div></body>`, path.join(dir, 'side-by-side.png'), paneW * 3 + 60);

      // Zoomed crops, one per region, at full resolution (what an agent should look at to see *what* differs).
      for (const r of regions) {
        const pad = 24, crop = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad) };
        crop.w = Math.min(wCss - crop.x, r.w + pad * 2); crop.h = Math.min(hCss - crop.y, r.h + pad * 2);
        const pw = Math.max(160, Math.min(crop.w * scale, 520));
        await renderHtml(browser, `<body style="margin:0 0 12px;background:#f4f4f4"><div style="font:600 14px sans-serif;margin:8px">${esc(screen.name)} — region ${r.id} at x=${r.x}, y=${r.y}, ${r.w}×${r.h} CSS px</div><div style="white-space:nowrap">${paneHtml('Figma', uris.f, wCss, hCss, [], crop, pw)}${paneHtml('App', uris.i, wCss, hCss, [], crop, pw)}${paneHtml('Diff', uris.d, wCss, hCss, [], crop, pw)}</div></body>`, path.join(dir, `region-${r.id}.png`), pw * 3 + 60);
      }

      const res = { name: screen.name, cssSize: [wCss, hCss], url: impl.url, figma: fig.source, figmaLastModified: fig.lastModified, mismatchPct, sizeMismatch, regions,
        files: { sideBySide: `${screen.name}/side-by-side.png`, figma: `${screen.name}/figma.png`, impl: `${screen.name}/impl.png`, diff: `${screen.name}/diff.png`, regions: regions.map(r => `${screen.name}/region-${r.id}.png`) } };
      results.push(res);
      console.log(`${mismatchPct}% differ, ${regions.length} region(s)${sizeMismatch ? ', SIZE MISMATCH' : ''}`);
    } catch (e) {
      results.push({ name: screen.name, error: e.message });
      console.log(`ERROR: ${e.message}`);
    }
  }
} finally { await browser.close(); }

// ---------- outputs ----------
await fs.writeFile(path.join(outDir, 'summary.json'), JSON.stringify({ generatedAt: new Date().toISOString(), scale, results }, null, 2));
await fs.writeFile(path.join(outDir, 'report.html'), reportHtml(results));
console.log(`\nReport:  ${path.join(outDir, 'report.html')}\nSummary: ${path.join(outDir, 'summary.json')}`);
if (failOver !== undefined && results.some(r => r.error || r.mismatchPct > failOver)) process.exit(1);

function reportHtml(results) {
  const sections = results.map((r, n) => r.error
    ? `<section><h2>${esc(r.name)}</h2><p class="err">${esc(r.error)}</p></section>`
    : `<section id="s${n}"><h2>${esc(r.name)} <small>${r.mismatchPct}% differ${r.sizeMismatch ? ' · <b class="err">size mismatch</b>' : ''}</small></h2>
      <p class="meta">App: <a href="${esc(r.url)}">${esc(r.url)}</a> · Figma: ${esc(r.figma)}${r.figmaLastModified ? ` (modified ${esc(r.figmaLastModified)})` : ''}</p>
      <div class="tabs" data-s="${n}">${['Side by side', 'Overlay', 'Swipe', 'Diff'].map((t, i) => `<button data-v="${i}"${i ? '' : ' class="on"'}>${t}</button>`).join('')}</div>
      <div class="v v0" style="--w:${r.cssSize[0]}px"><figure><figcaption>Figma</figcaption><img src="${r.files.figma}"></figure><figure><figcaption>App</figcaption><img src="${r.files.impl}"></figure></div>
      <div class="v v1" hidden style="--w:${r.cssSize[0]}px"><label>App opacity <input type="range" min="0" max="100" value="50" class="op"></label><div class="stack"><img src="${r.files.figma}"><img src="${r.files.impl}" class="top" style="opacity:.5"></div></div>
      <div class="v v2" hidden style="--w:${r.cssSize[0]}px"><label>Swipe <input type="range" min="0" max="100" value="50" class="sw"></label><div class="stack"><img src="${r.files.figma}"><img src="${r.files.impl}" class="top" style="clip-path:inset(0 0 0 50%)"></div><p class="meta">Left of the line: Figma · right: App</p></div>
      <div class="v v3" hidden style="--w:${r.cssSize[0]}px"><img src="${r.files.diff}"></div>
      ${r.regions.length ? `<h3>Differing regions (CSS px)</h3><ol>${r.regions.map(g => `<li><a href="${g.id && r.files.regions[g.id - 1]}">x=${g.x}, y=${g.y}, ${g.w}×${g.h}</a></li>`).join('')}</ol>` : ''}
    </section>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Figma vs App</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;background:#fafafa}section{background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:24px}
small{font-weight:400;color:#555}.meta{color:#666}.err{color:#c00}.tabs button{margin-right:4px;padding:4px 10px;border:1px solid #bbb;background:#fff;border-radius:4px;cursor:pointer}.tabs .on{background:#222;color:#fff}
.v0{display:flex;gap:16px;align-items:flex-start}figure{margin:0;flex:1}figure img,.v3 img,.stack img{width:var(--w);max-width:100%;border:1px solid #ccc;display:block}
.v[hidden]{display:none!important}.v label{display:block;margin:8px 0}.stack{position:relative;display:block;width:fit-content;max-width:100%}.stack .top{position:absolute;inset:0}</style>
<h1>Figma vs App</h1><p class="meta">Generated ${new Date().toLocaleString()} · images are at ${scale}x · red in Diff = differs, yellow = anti-aliasing only.</p>
<nav>${results.map((r, n) => `<a href="#s${n}">${esc(r.name)}</a> (${r.error ? 'error' : r.mismatchPct + '%'})`).join(' · ')}</nav>
${sections}
<script>
document.querySelectorAll('.tabs').forEach(t=>t.addEventListener('click',e=>{const v=e.target.dataset.v;if(v===undefined)return;const s=t.parentElement;
t.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));s.querySelectorAll('.v').forEach(d=>d.hidden=!d.classList.contains('v'+v));}));
document.querySelectorAll('.op').forEach(i=>i.addEventListener('input',()=>i.closest('.v').querySelector('.top').style.opacity=i.value/100));
document.querySelectorAll('.sw').forEach(i=>i.addEventListener('input',()=>i.closest('.v').querySelector('.top').style.clipPath='inset(0 0 0 '+i.value+'%)'));
</script>`;
}
```

## Appendix C: `e2e/figma-styles.spec.ts`

```ts
/**
 * figma-styles.spec.ts — assert the running app's computed CSS against values pulled from Figma.
 *
 * Reads visual-fidelity.json and design-specs/<screen>/spec.json (written by scripts/figma-pull.mjs).
 * Needs no Figma token: in CI it only reads the stored specs.
 * For each screen with an "elements" map (Figma layer -> CSS selector), it opens the page and checks
 * the matching computed styles: colors, padding, gap, radius, border, fixed sizes, and text styles.
 * Values are compared as the design states them, whether or not a Figma variable is bound; when one
 * is, its name is shown as a label. One assertion per screen lists every mismatch, e.g.
 *   Actions/Review (.review-btn): padding-top expected 10px [spacing/sm], got 12px
 * The same list is written to .visual-fidelity/styles/<screen>.json for agents.
 *
 * Run: npx playwright test e2e/figma-styles.spec.ts   (app must be running at config.baseUrl)
 *
 * "elements" values: a selector string, or { "selector": "...", "props": [only these], "skip": [not these] }.
 * Keys: a Figma node id ("120:4610"), a full layer path ("Card/Actions/Review"), or a path suffix ("Actions/Review").
 */
/* eslint-disable playwright/no-conditional-in-test -- data-driven: one generated test per configured screen */
import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(fs.readFileSync(process.env.VF_CONFIG || 'visual-fidelity.json', 'utf8'));
const cacheRoot = path.resolve(cfg.storeDir || 'design-specs');
const outDir = path.resolve(cfg.outDir || '.visual-fidelity', 'styles');
const TOL_PX = cfg.styleTolerancePx ?? 0.5;      // px values may differ by this much
const TOL_COLOR = cfg.styleToleranceColor ?? 2;  // per RGB channel (0-255)

type SpecNode = {
  id: string; name: string; type: string; path: string; w?: number; h?: number;
  sizing?: { h: string; v: string };
  layout?: { mode: string; padding: number[]; gap: number };
  fill?: string; stroke?: { color: string; weight: number }; radius?: number | number[]; opacity?: number;
  text?: { font?: string; weight?: number; size?: number; lineHeight?: number; letterSpacing?: number };
  tokens?: Record<string, string>;   // css property -> Figma variable name (label only)
};
type Expect =
  | { kind: 'px'; v: number } | { kind: 'color'; v: number[] } | { kind: 'num'; v: number; tol: number }
  | { kind: 'contains'; v: string };

function hexToRgba(s: string): number[] {
  const m = s.match(/#([0-9a-f]{6})(?:\s*@([\d.]+))?/i)!;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? Number(m[2]) : 1];
}

/** Figma spec node -> expected computed CSS. Only properties Figma states explicitly. */
function expectedFor(n: SpecNode): Record<string, Expect> {
  const e: Record<string, Expect> = {};
  if (n.fill) e[n.type === 'TEXT' ? 'color' : 'background-color'] = { kind: 'color', v: hexToRgba(n.fill) };
  if (n.layout) {
    const [t, r, b, l] = n.layout.padding;
    Object.assign(e, { 'padding-top': { kind: 'px', v: t }, 'padding-right': { kind: 'px', v: r }, 'padding-bottom': { kind: 'px', v: b }, 'padding-left': { kind: 'px', v: l } });
    if (n.layout.gap) e[n.layout.mode === 'HORIZONTAL' ? 'column-gap' : 'row-gap'] = { kind: 'px', v: n.layout.gap };
  }
  if (n.radius !== undefined) {
    const [tl, tr, br, bl] = Array.isArray(n.radius) ? n.radius : [n.radius, n.radius, n.radius, n.radius];
    Object.assign(e, { 'border-top-left-radius': { kind: 'px', v: tl }, 'border-top-right-radius': { kind: 'px', v: tr }, 'border-bottom-right-radius': { kind: 'px', v: br }, 'border-bottom-left-radius': { kind: 'px', v: bl } });
  }
  if (n.stroke) { e['border-top-width'] = { kind: 'px', v: n.stroke.weight }; e['border-top-color'] = { kind: 'color', v: hexToRgba(n.stroke.color) }; }
  if (n.opacity !== undefined) e['opacity'] = { kind: 'num', v: n.opacity, tol: 0.01 };
  if (n.sizing?.h === 'FIXED' && n.w !== undefined) e['width'] = { kind: 'px', v: n.w };
  if (n.sizing?.v === 'FIXED' && n.h !== undefined) e['height'] = { kind: 'px', v: n.h };
  if (n.text) {
    if (n.text.size) e['font-size'] = { kind: 'px', v: n.text.size };
    if (n.text.weight) e['font-weight'] = { kind: 'num', v: n.text.weight, tol: 0 };
    if (n.text.lineHeight) e['line-height'] = { kind: 'px', v: n.text.lineHeight };
    e['letter-spacing'] = { kind: 'px', v: n.text.letterSpacing ?? 0 };
    if (n.text.font) e['font-family'] = { kind: 'contains', v: n.text.font };
  }
  return e;
}

function findNode(spec: SpecNode[], key: string): SpecNode | undefined {
  return spec.find(n => n.id === key) ?? spec.find(n => n.path === key) ?? spec.find(n => n.path.endsWith('/' + key)) ?? spec.find(n => n.name === key);
}

function compare(prop: string, exp: Expect, actual: string, token?: string): string | null {
  const r = compareRaw(prop, exp, actual);
  return r && token ? r.replace(/ expected (.+?), got /, ` expected $1 [${token}], got `) : r;
}

function compareRaw(prop: string, exp: Expect, actual: string): string | null {
  const show = (v: number) => `${+v.toFixed(2)}px`;
  if (exp.kind === 'px') {
    const a = actual === 'normal' && prop === 'letter-spacing' ? 0 : parseFloat(actual);
    if (Number.isNaN(a)) return `${prop} expected ${show(exp.v)}, got "${actual}"`;
    return Math.abs(a - exp.v) <= TOL_PX ? null : `${prop} expected ${show(exp.v)}, got ${show(a)}`;
  }
  if (exp.kind === 'num') {
    const a = parseFloat(actual);
    return Math.abs(a - exp.v) <= exp.tol ? null : `${prop} expected ${exp.v}, got ${actual}`;
  }
  if (exp.kind === 'contains') {
    return actual.toLowerCase().includes(exp.v.toLowerCase()) ? null : `${prop} expected to include "${exp.v}", got ${actual}`;
  }
  const m = actual.match(/rgba?\(([^)]+)\)/);
  const fmt = (c: number[]) => `rgba(${c.slice(0, 3).join(', ')}, ${+c[3].toFixed(2)})`;
  if (!m) return `${prop} expected ${fmt(exp.v)}, got "${actual}"`;
  const a = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if (a.length === 3) a.push(1);
  const ok = a.slice(0, 3).every((c, i) => Math.abs(c - exp.v[i]) <= TOL_COLOR) && Math.abs(a[3] - exp.v[3]) <= 0.02;
  return ok ? null : `${prop} expected ${fmt(exp.v)}, got ${fmt(a)}`;
}

async function readStyles(page: Page, selector: string, props: string[]) {
  return page.locator(selector).first().evaluate((el, props) => {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return Object.fromEntries(props.map(p => [p, p === 'width' ? `${r.width}px` : p === 'height' ? `${r.height}px` : cs.getPropertyValue(p)]));
  }, props);
}

for (const screen of cfg.screens as any[]) {
  if (!screen.elements) continue;
  test(`figma styles: ${screen.name}`, async ({ page }) => {
    const dir = path.join(cacheRoot, screen.name);
    expect(fs.existsSync(path.join(dir, 'spec.json')), `no stored spec; run: node scripts/figma-pull.mjs --only ${screen.name}`).toBe(true);
    const stored = JSON.parse(fs.readFileSync(path.join(dir, 'spec.json'), 'utf8'));
    const spec: SpecNode[] = stored.nodes ?? stored;
    await page.setViewportSize({ width: Math.round(screen.viewport?.width ?? spec[0].w!), height: Math.round(screen.viewport?.height ?? spec[0].h!) });
    await page.goto(new URL(screen.path || '/', cfg.baseUrl).toString());
    // Wait for the content itself, not network idle (discouraged; hangs on polling/analytics). Set "waitFor" per screen.
    await expect(page.locator(screen.waitFor || screen.selector || 'body').first()).toBeVisible();
    await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await page.evaluate(() => document.fonts.ready);

    const problems: string[] = [];
    const results: any[] = [];
    for (const [key, val] of Object.entries<any>(screen.elements)) {
      const entry = typeof val === 'string' ? { selector: val } : val;
      const label = `${key} (${entry.selector})`;
      const node = findNode(spec, key);
      if (!node) { problems.push(`${label}: no Figma layer matches "${key}"`); continue; }
      if (await page.locator(entry.selector).count() === 0) { problems.push(`${label}: selector not found in the page`); continue; }
      let exp = expectedFor(node);
      if (entry.props) exp = Object.fromEntries(Object.entries(exp).filter(([p]) => entry.props.includes(p)));
      if (entry.skip) exp = Object.fromEntries(Object.entries(exp).filter(([p]) => !entry.skip.includes(p)));
      const actual = await readStyles(page, entry.selector, Object.keys(exp));
      const tokenFor = (p: string) => node.tokens?.[p] ?? (p.endsWith('-gap') ? node.tokens?.['gap'] : undefined);
      const mism = Object.entries(exp).map(([p, e]) => compare(p, e, actual[p], tokenFor(p))).filter(Boolean) as string[];
      results.push({ figma: key, figmaId: node.id, selector: entry.selector, checked: Object.keys(exp), tokens: node.tokens ?? {}, mismatches: mism });
      problems.push(...mism.map(m => `${label}: ${m}`));
    }
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, `${screen.name}.json`), JSON.stringify({ screen: screen.name, figmaVersion: stored.version, results }, null, 2));
    expect(problems, `\n${problems.join('\n')}\n`).toEqual([]);
  });
}
```

## Appendix D: `.claude/skills/figma-fidelity/SKILL.md`

```markdown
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
```

## Appendix E: `visual-fidelity.json` (starter)

```json
{
  "baseUrl": "http://localhost:4200",
  "figmaFileKey": "AbC123xyz",
  "storeDir": "design-specs",
  "scale": 2,
  "threshold": 0.1,
  "styleTolerancePx": 0.5,
  "hide": ["app-toast-host", "[data-vrt-hide]"],
  "screens": [
    {
      "name": "orders-list",
      "story": "ABC-123",
      "feature": "Orders",
      "release": "2027.1",
      "figma": "https://www.figma.com/design/AbC123xyz/Project?node-id=120-4512",
      "path": "/orders?fixture=figma",
      "waitFor": "app-orders-list .row",
      "viewport": { "height": 900 }
    },
    {
      "name": "order-card",
      "story": "ABC-123",
      "feature": "Orders",
      "release": "2027.1",
      "figma": "120:4600",
      "path": "/dev/gallery/order-card",
      "selector": "app-order-card",
      "elements": {
        "Order card": "app-order-card .card",
        "Header/Title": "app-order-card h2",
        "Actions": "app-order-card .actions",
        "Actions/Review": "app-order-card button.review",
        "Review/Label": { "selector": "app-order-card button.review", "props": ["color", "font-size", "font-weight"] },
        "Status chip": { "selector": "app-order-card .status-chip", "skip": ["width"] }
      }
    },
    {
      "name": "order-card-empty",
      "story": "ABC-123",
      "figma": "120:4700",
      "path": "/dev/gallery/order-card?state=empty",
      "selector": "app-order-card"
    }
  ]
}
```
