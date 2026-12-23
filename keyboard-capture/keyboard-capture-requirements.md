# Keyboard capture: requirements and test coverage

How to set it up and use it: [README.md](README.md)

December 23, 2026

**The tool:** a TypeScript script that presses Tab through a web page in Playwright, takes a screenshot at every stop, and reports the focus order and focus indicators as images plus JSON. It also presses the arrow keys, Home and End inside lists, trees, tabs, radio groups, menus, toolbars and grids.

**Status:** every "must" requirement below passes in Chromium on Linux. Three gaps remain before calling it production ready (see "Not ready yet").

## How it was tested

| Test set | Size | What it proves |
|---|---|---|
| Criteria tests (`keyboard-capture.criteria.spec.ts`) | 91 small pages, 1 to 8 per requirement | Each requirement on its own, including planted bugs with a known right answer |
| W3C ARIA Authoring Practices examples ([source](https://github.com/w3c/aria-practices)) | 76 real pages, 1,751 Tab stops | Pages the author of the tool didn't write. Order is compared with plain Tab presses. The final version was rechecked on 12 of them, 213 stops |
| W3C widget examples, with arrow keys on | 39 of those pages: 28 widgets, 185 items | Reference widgets that should have no arrow-key problems. None were reported. Every key was compared with plain key presses, and the 20 pages with a widget were captured twice |
| Angular 20 apps | 2 apps (CDK and Material), 7 screen states | Virtual scroll, listboxes with 500 items, dialogs, form fields, scrolling panels |
| Angular arrow-key scenarios | 18 runs: Miller columns with four virtual lists, Material widgets, a dialog, slow-loading data | Each captured twice and compared with plain key presses. Includes five planted bugs, all caught |
| Command-line checks | 7 checks | Exit codes, cleanup, options, sessions, 120-stop page |
| Setup check | Clean project, following the README | Works from a subfolder, and with each `type` setting in `package.json` |

The W3C pages, the 18 Angular runs and the full command-line checks were done just before the tool was renamed from `tab-capture`. After the rename, the 91 small pages, 6 of the Angular runs and the setup check were run again, and all passed.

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
| **Arrow keys** (`arrowKeys` option) | | | |
| F1 | Go through the items of listboxes, trees, tabs, radio groups, menu bars and toolbars, including widgets that use `aria-activedescendant` | 7 | 28 W3C widgets; Material tabs, radios, lists, toggles, chips and tree; a list in a dialog |
| F2 | Report keys that do nothing, skip items, stop early, lose focus or go to the wrong item | 8 | Found a real Home and End problem in Angular CDK (see below) |
| F3 | Record where ArrowUp, the side arrows, Home and End go, including into the next column | 5 | 28 W3C widgets, Angular Miller columns |
| F4 | Check the focus indicator on every item, including in scrolling lists | 3 | Angular virtual lists |
| F5 | Can be turned off, respect the item limit, leave typing controls alone, and list what it didn't try | 8 | Command line |
| **Report** | | | |
| D1 | Give each stop's role and name, and never write typed values to the report | 2 | W3C pages |
| D2 | Flag controls with no accessible name | 3 | An unnamed button in an Angular app |
| D3 | Give a selector that matches exactly one element | 2 | All 1,751 W3C stops |
| D4 | Mark upward and leftward jumps | 2 | Angular columns screen |
| D5 | List mouse-only controls, without listing hidden or arrow-key items | 4 | W3C pages, Angular listbox |
| D6 | Link every stop to its images, and create every file it names | All 91 | All W3C pages, both Angular apps |
| **Operation** | | | |
| E1 | Work on pages with a strict Content Security Policy | 2 | |
| E2 | Remove its old images, and leave other files alone | | Command line (2 checks) |
| E3 | Survive controls that are removed or re-rendered on focus | 2 | |
| E4 | Exit with an error and a clear message when it can't run | | Command line (3 checks) |
| E5 | Leave the page's HTML as it found it | 57 of 91 (not checked with arrow keys on) | |
| E6 | Give the same result twice | | 19 W3C pages with Tab; 20 W3C pages and 18 Angular runs with arrow keys |

A3 to A8, C1 and C7 rely mostly on small pages written for the purpose, because real pages rarely contain those bugs.

## Not ready yet

| Gap | Why it matters | What closes it |
|---|---|---|
| **Firefox and WebKit untested** | Tab order rules differ. Safari skips links by default | Run the criteria tests in both browsers |
| **Windows and macOS untested** | The command-line runner starts other programs and handles file paths | Run it once on the machine that will use it |
| **Not tried on the real app** | Login, real data and custom components may expose new problems | Capture 3 to 5 real screens and compare them with tabbing by hand |

## Found along the way: Home and End in Angular CDK virtual lists

In a `cdkListbox` inside a `cdk-virtual-scroll-viewport` (CDK 20.2.14, 500 items), Home and End only reach the rows that are currently drawn. After 30 presses of ArrowDown, plain key presses gave:

- Home went to item 25, not item 1.
- End went to item 30, not item 500.

ArrowDown and ArrowUp worked. The tool reports this as a problem. The fix belongs in the app: handle Home and End itself, scroll the viewport to the first or last item, then move focus once that row is drawn.

## Known limits

- Arrow keys can change the page. Many widgets select an item as soon as it gets focus, so use `--tab-only` (or `arrowKeys: false`) if nothing may change.
- Arrow keys aren't tested in dropdowns, comboboxes, sliders, number fields or iframes. `arrowSkipped` in the report lists these. Closed menus, date fields and text fields aren't tested or listed.
- If moving to an item loads more data, raise `--settle-ms` above the loading time. Otherwise the next key can be pressed before the data arrives, and the report shows the old column.
- A second run on the same open page starts from where the first one left the lists. Reload the page between runs.
- Widgets are tested in Tab order, one after another. ArrowLeft into an earlier column lands wherever that column was left.
- In grids, the walk goes down one column. The side arrows, Home and End are tried once.
- If selecting an item changes its background, that counts as a visible change even without a focus ring.
- Open menus and dropdowns: the walk starts at the top of the page, so results aren't useful. Modal dialogs work.
- Pages that keep loading content as you Tab have no fixed order. The tool stops at the limit and says so.
- "Visible change" means pixels changed, not that the indicator meets WCAG. Contrast is a median and a hint for a person to judge.
- The text cursor isn't captured, so a text field whose only sign of focus is the cursor is reported as "none visible".
- Pointer-style checks don't look inside shadow DOM.
- Screenshots show whatever is on the page, including typed values. Use test data.

## Speed

About 0.4 seconds per Tab stop or item. A 120-stop page takes about 45 seconds on a 2-core machine.
