# Keyboard capture

A TypeScript script for Playwright that works through a web page with the keyboard and takes a screenshot at every step. It shows where focus goes, in what order, and whether you can see it.

It does two things:

1. **Tab:** presses Tab through the whole page.
2. **Arrow keys, Home and End:** goes through the items inside lists, trees, tabs, radio groups, menu bars, toolbars and grids.

You get images, one contact sheet per part of the page, and a JSON report. Nobody has to press keys by hand.

**Only need Tab?** Use `--tab-only`, or the smaller [tab-capture](../tab-capture/README.md).

**Status:** thoroughly tested in Chromium on Linux. Not yet tested in Firefox or WebKit, or on Windows or macOS. Details: [keyboard-capture-requirements.md](keyboard-capture-requirements.md).

## What the output looks like

These come from a demo page with four columns. Each column is a virtual list.

| File | Shows |
|---|---|
| [overview.png](sample-output/overview.png) | The page with every Tab stop numbered, and the path between them |
| [contact-sheet.png](sample-output/contact-sheet.png) | Every Tab stop in order, with close-ups with and without focus |
| [002-arrow-sheet.png](sample-output/002-arrow-sheet.png) | Every item reached with the arrow keys in the list at Tab stop 2 |
| [002-arrow-sheet-with-bugs.png](sample-output/002-arrow-sheet-with-bugs.png) | The same list with bugs added on purpose: Home and End go to the wrong item, and item 6 has no focus ring |
| [report.json](sample-output/report.json) | Everything as data |

## Set up

You need Node 22.18 or later for the command line. The Playwright test has no Node requirement beyond Playwright's own.

1. In your project, install the packages:

   ```bash
   npm install --save-dev @playwright/test @playwright/cli
   npx playwright install chromium
   ```

2. Copy these files into one folder, for example `e2e/keyboard-capture/`:

   | File | Needed for |
   |---|---|
   | `keyboard-capture.ts` | Everything. This is the capture itself |
   | `keyboard-capture.cli.mts` | The command line |
   | `keyboard-capture.spec.ts` | Running it as a Playwright test |
   | `keyboard-capture.criteria.spec.ts` | Optional. The tool's own tests |

3. Add the output folder to `.gitignore`. Screenshots show whatever is on the page, so **use test data only**.

## Use it from the command line

Best for checking one page while you work.

```bash
# 1. Open the page
npx playwright-cli open http://localhost:4200/your-route

# 2. Capture it
node e2e/keyboard-capture/keyboard-capture.cli.mts keyboard-output
```

Run both commands from the same folder. Then open `keyboard-output/contact-sheet.png`.

It prints a short summary:

```json
{"report":"keyboard-output/report.json",
 "end":{"reason":"left page","detail":"focus left the page after the last stop"},
 "counts":{"stops":6,"noVisibleIndicator":0,"arrowProblems":3},
 "arrows":[{"widget":"listbox \"Regions\"","items":8,"end":"max items",
   "problems":["Home went to option \"Region 2\", which isn't the first item"]}]}
```

(Shortened. The real summary has more counts.)

### Options

| Option | Default | What it does |
|---|---|---|
| (first argument) | `keyboard-capture` | Output folder. Old images from an earlier run are removed; other files are kept |
| `--tab-only` | off | Skips the arrow keys, Home and End |
| `--max-stops` | 100 | Stops after this many Tab stops |
| `--max-items` | 20 | Stops after this many items in each widget |
| `--settle-ms` | 50 | Shortest wait after each key press |
| `--session` | none | Uses a named Playwright CLI session |

### Good to know

- **Arrow keys can change the page.** Many widgets select an item as soon as it gets focus. The tool never presses Enter, Space or Escape. Use `--tab-only` if nothing may change.
- **Reload before you run it again:** `npx playwright-cli reload`. Otherwise lists start from where the last run left them.
- **If selecting an item loads data,** set `--settle-ms` longer than the load takes, for example `--settle-ms 500`. Otherwise the next key can be pressed before the data arrives.

### Get the page into the right state first

The capture starts from the page as it is now.

```bash
# A page behind a login: sign in once in a visible browser, then save it
npx playwright-cli open http://localhost:4200 --headed
npx playwright-cli state-save auth.json
# Next time, load it after opening the browser
npx playwright-cli state-load auth.json

# A dialog: open it with the keyboard, then capture
npx playwright-cli press Tab
npx playwright-cli press Enter

# A narrow screen
npx playwright-cli resize 320 640
```

Don't commit `auth.json`. It holds your sign-in.

Open dialogs with the keyboard, not the mouse. After a mouse click, browsers may hide the first focus ring. With a dialog open, the capture stays inside it.

## Use it as a Playwright test

Best for CI, or for checking the same pages again and again.

1. Open `keyboard-capture.spec.ts` and replace `/some-route` with your page. It uses `baseURL` from your Playwright config.
2. Add any steps needed to reach the right state.
3. Run it:

   ```bash
   npx playwright test keyboard-capture.spec
   ```

The contact sheets and report are attached to the Playwright HTML report. The test fails if:

- focus seems to be trapped, or the stop limit is reached
- a control has no visible focus indicator
- a widget has an arrow-key problem

For several pages, loop over the routes:

```ts
for (const route of ['/orders', '/customers']) {
  test(`keyboard focus: ${route}`, async ({ page }, testInfo) => {
    // same body as the example, with page.goto(route)
  });
}
```

You can also call the function in your own tests:

```ts
import { captureKeyboard } from './keyboard-capture';

const report = await captureKeyboard(page, { outDir: 'keyboard-output', maxItems: 40, settleMs: 500 });
```

It takes `outDir`, `maxStops`, `maxItems`, `settleMs`, `arrowKeys` (`false` for Tab only) and `padding` (pixels around each close-up). It returns the report. Only the command line and the example test write `report.json`.

## How it decides what to press

It reads the ARIA `role` in the page's HTML, as screen readers do. After the Tab pass, it looks at each Tab stop and the elements around it.

| Role | First key tried |
|---|---|
| `listbox`, `tree`, `radiogroup`, `menu`, `grid`, `treegrid` | ArrowDown |
| `tablist`, `toolbar`, `menubar` | ArrowRight |

- `aria-orientation` overrides the default.
- If the first key does nothing, most widgets get one try with the other direction.
- Native radio buttons work without a role.

It repeats that key, with a screenshot at each item, until it reaches the end, wraps around, gets stuck, loses focus, leaves the widget or hits the item limit. Then it tries the opposite arrow, Home, End and the two side arrows, and records where each one went.

**A list made of plain `div`s without a role isn't recognized,** so its arrow keys aren't tried. Screen readers wouldn't recognize it as a list either.

## Read the results

Start with `contact-sheet.png`. Cards with a red border need a look. Then open each `NNN-arrow-sheet.png`, where `NNN` is the widget's Tab stop. Problems are in red at the top.

### Image names

| File | What it is |
|---|---|
| `003.png` | The whole window at Tab stop 3 |
| `003-focused.png`, `003-unfocused.png` | Close-ups of that element with and without focus |
| `003-arrow-05.png` | Item 5 in the widget at Tab stop 3. It has `-focused` and `-unfocused` close-ups too |

### Main fields in `report.json`

| Field | Meaning |
|---|---|
| `end` | Why the Tab pass ended: `left page` and `returned to start` are normal. `possible trap` and `max stops` need a look |
| `counts` | Totals for each kind of finding |
| `stops[]` | One entry per Tab stop: images, role and name, selector, Angular component, focus details, position |
| `stops[].focus.indicator` | `visible change`, `none visible`, `stays after blur`, `off screen` or `unknown` |
| `stops[].focus.changeContrast` | Contrast between the focused and unfocused colors. A hint, not a WCAG result |
| `stops[].focus.coveredBy` | What hides the focused element, such as a sticky footer |
| `stops[].jump` | Focus moved `up`, or `left` on the same row. Not always wrong |
| `clickableNotReached[]` | Things that look clickable but Tab never reached |
| `arrowWidgets[]` | One entry per widget: key used, items, why it ended, where the other keys went, and `problems` |
| `arrowSkipped[]` | Dropdowns, sliders, number fields and iframes whose arrow keys weren't tried. Check these by hand |

### What the findings usually mean

| Finding | Likely cause | Usual fix |
|---|---|---|
| `none visible` | `outline: none` with nothing in its place | Add a `:focus-visible` style |
| No accessible name | An icon button without a label | Add `aria-label` or visible text |
| `possible trap` | A Tab key handler that sends focus back | Let Tab leave the component |
| `clickableNotReached` | A click handler on a `div` | Use a `button` |
| Arrow keys "didn't move to another item" | The role is set, but there's no key handling | Add it, for example with Angular CDK's `cdkListbox` or `ListKeyManager` |
| Home or End went to the wrong item | A virtual list that only knows the rows on screen | Scroll to the first or last item, then focus it |
| Skipped items, or focus disappeared | A virtual list moved focus before the row was drawn | Wait for the row, then focus it |
| "only some rows are in the page" | A virtual list without position information | Set `aria-setsize` and `aria-posinset` on each item |

### Angular CDK virtual lists

A `cdkListbox` inside a `cdk-virtual-scroll-viewport` has the Home and End problem without any mistake in your code (seen in CDK 20.2.14). It only knows the rows that are drawn. The app has to handle those two keys itself.

## Use it with Claude Code

Add something like this to the project's `CLAUDE.md`:

```markdown
## Keyboard checks
After changing how a page is used with the keyboard:
1. `npx playwright-cli open <url>` and get the page into the state to check.
2. `node e2e/keyboard-capture/keyboard-capture.cli.mts keyboard-output`
3. Read the printed summary. Open `report.json` only for the stops or widgets with problems.
4. Fix, reload the page, and run it again.
Quote the report for every finding. Don't claim WCAG conformance from it.
```

The summary is short on purpose, so an agent doesn't have to read every image.

## Troubleshooting

| Problem | Try |
|---|---|
| "the capture didn't finish" | Open a page with `playwright-cli open` first, from the same folder. The rest of the message says what went wrong |
| Error about `stripTypeScriptTypes` | Update to Node 22.18 or later |
| `ExperimentalWarning` | Harmless. Node prints it when it reads TypeScript |
| A widget is missing from `arrowWidgets` | Check it has one of the roles above, and that Tab reaches it |
| The next column shows old data | Raise `--settle-ms` |
| Different results the second time | Reload the page between runs |
| The Playwright test times out | Raise `test.setTimeout`. Allow about half a second per Tab stop and item |

## Limits

- Dropdowns, comboboxes, sliders, number fields and iframes: Tab is tested, arrow keys aren't.
- Open menus and dropdowns: the walk starts at the top of the page, so results aren't useful. Dialogs work.
- Grids: it goes down one column and tries the side arrows once.
- A selected background color counts as a visible change, even without a focus ring.
- A text field whose only sign of focus is the text cursor is reported as `none visible`.
- It finds problems. It doesn't prove a page is accessible, and doesn't replace testing with a screen reader.

The full list is in [keyboard-capture-requirements.md](keyboard-capture-requirements.md).

## Change it safely

After editing `keyboard-capture.ts`, run its own tests. They're 91 small pages with known answers, and take about two minutes:

```bash
npx playwright test keyboard-capture.criteria.spec
```

Keep `keyboard-capture.ts` in one file with type-only imports. The command line sends that file to the browser session as it is.
