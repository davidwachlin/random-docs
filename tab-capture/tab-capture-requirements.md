# Tab capture tool: requirements and test coverage

December 22, 2026

**The tool:** a TypeScript script that presses Tab through a web page in Playwright, takes a screenshot at every stop, and reports the focus order and focus indicators as images plus JSON.

**Status:** every "must" requirement below passes in Chromium on Linux. Four gaps remain before calling it production ready (see "Not ready yet").

## How it was tested

| Test set | Size | What it proves |
|---|---|---|
| Criteria tests (`tab-capture.criteria.spec.ts`) | 60 small pages, 1 to 4 per requirement | Each requirement on its own, including planted bugs with a known right answer |
| W3C ARIA Authoring Practices examples ([source](https://github.com/w3c/aria-practices)) | 76 real pages, 1,751 Tab stops | Pages the author of the tool didn't write. Order is compared with plain Tab presses |
| Angular 20 apps | 2 apps (CDK and Material), 7 screen states | Virtual scroll, listboxes, dialogs, form fields, scrolling panels |
| Command-line checks | 6 checks | Exit codes, cleanup, sessions, 120-stop page |

Before fixes, 14 of the first 58 criteria tests found real bugs. All of them are fixed.

## Must have

| ID | The tool must... | Criteria pages | Also checked on |
|---|---|---|---|
| **Order** | | | |
| A1 | Record every Tab stop in the browser's real order, skipping disabled and hidden items | 2 | 74 W3C pages, both Angular apps |
| A2 | Put positive `tabindex` items where the browser does | 2 | |
| A3 | Start at the top, wherever focus was before | 2 | |
| A4 | Say how the walk ended, including for pages with one control or none | 3 | 74 W3C pages |
| A5 | Report focus traps, including on the first control | 4 | |
| A6 | Report hitting the stop limit, and handle a 120-stop page | 2 | Command line; 2 endless W3C feeds |
| A7 | Stay inside an open modal dialog and not call that a trap | 2 | Dialogs in both Angular apps |
| A8 | Treat non-modal dialogs, such as cookie banners, as part of the page | 2 | |
| A9 | Handle controls with several stops: date fields, iframes (same site and other sites), radio groups | 4 | W3C feed in an iframe |
| A10 | Work with shadow DOM | 2 | Skip button on the W3C pages |
| **Focus indicator** | | | |
| C1 | Flag controls with no visible focus indicator | 3 | Planted bug in an Angular app |
| C2 | Recognize outlines, shadows, borders, backgrounds, underlines, wrapper styles and skip links | 3 | W3C pages, Angular Material |
| C3 | Wait for transitions and smooth scrolling to finish | 2 | Angular Material |
| C4 | Not be fooled by a neighbor's ring, or by a ring that stays after focus leaves | 2 | Angular listbox |
| C5 | Compare correctly inside scrolling panels | 2 | Angular columns screen |
| C6 | Report controls covered by something, such as a sticky footer | 2 | No false alarms on the W3C pages |
| C7 | Measure the contrast of the focus change | 2 | |
| C8 | Work on high-density and 320px-wide screens | 2 | |
| **Report** | | | |
| D1 | Give each stop's role and name, and never write typed values to the report | 2 | W3C pages |
| D2 | Flag controls with no accessible name | 3 | An unnamed button in an Angular app |
| D3 | Give a selector that matches exactly one element | 2 | All 1,751 W3C stops |
| D4 | Mark upward and leftward jumps | 2 | Angular columns screen |
| D5 | List mouse-only controls, without listing hidden or arrow-key items | 4 | W3C pages, Angular listbox |
| D6 | Link every stop to its images, and create every file it names | All 60 | All W3C pages, both Angular apps |
| **Operation** | | | |
| E1 | Work on pages with a strict Content Security Policy | 2 | |
| E2 | Remove its old images, and leave other files alone | | Command line (2 checks) |
| E3 | Survive controls that are removed or re-rendered on focus | 2 | |
| E4 | Exit with an error and a clear message when it can't run | | Command line (2 checks) |
| E5 | Leave the page's HTML as it found it | 56 of 60 | |
| E6 | Give the same result twice | | 19 W3C pages, captured twice |

A3 to A8, C1 and C7 rely mostly on small pages written for the purpose, because real pages rarely contain those bugs.

## Not ready yet

| Gap | Why it matters | What closes it |
|---|---|---|
| **Firefox and WebKit untested** | Tab order rules differ. Safari skips links by default | Run the criteria tests in both browsers |
| **Windows and macOS untested** | The command-line runner starts other programs and handles file paths | Run it once on the machine that will use it |
| **Not tried on the real app** | Login, real data and custom components may expose new problems | Capture 3 to 5 real screens and compare them with tabbing by hand |
| **Arrow keys not supported** | Lists, menus, trees and grids need them. The tool only counts those items | Decide whether this belongs in version 1 |

## Known limits

- Open menus and dropdowns: the walk starts at the top of the page, so results aren't useful. Modal dialogs work.
- Pages that keep loading content as you Tab have no fixed order. The tool stops at the limit and says so.
- "Visible change" means pixels changed, not that the indicator meets WCAG. Contrast is a median and a hint for a person to judge.
- The text cursor isn't captured, so a text field whose only sign of focus is the cursor is reported as "none visible".
- Pointer-style checks don't look inside shadow DOM.
- Screenshots show whatever is on the page, including typed values. Use test data.

## Speed

About 0.4 seconds per Tab stop. A 120-stop page takes about 45 seconds on a 2-core machine.

## Running it

Needs `@playwright/test`. The command line also needs `@playwright/cli` and Node 22.18 or later.

```bash
npm install --save-dev @playwright/test @playwright/cli
npx playwright install chromium

# The page open in Playwright CLI
npx playwright-cli open http://localhost:4200/your-route
node tab-capture.cli.ts output-folder --max-stops 100

# As a test: set the route in tab-order.spec.ts first
npx playwright test tab-order.spec.ts

# The tool's own tests, after any change to it
npx playwright test tab-capture.criteria.spec.ts
```

Keep `tab-capture.ts` and `tab-capture.cli.ts` in the same folder.
