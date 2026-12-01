# Wrapping text in virtualized Miller columns (Angular CDK): is it an accessibility requirement, and how do we build it?

*Research date: 2026-11-25*

Context: An Angular app built around Miller columns shows long hierarchical lists. Each column uses `@angular/cdk/scrolling` (`cdk-virtual-scroll-viewport` with a fixed `itemSize`). A new requirement says to **wrap text in the list cards**, so each card's height is no longer fixed. That breaks CDK's fixed-size virtual scrolling.

This doc has three parts:

1. **TL;DR**: the short answer and what I recommend.
2. **Google's answer, word for word**: what Google's AI gave for the same question.
3. **My review and analysis**: what Google got right, what it got wrong or missed, the WCAG and legal details, the options ranked, code sketches, and a test plan.

---

## 1. TL;DR

**Is wrapping required for accessibility?** No, WCAG doesn't require wrapping by name. What WCAG 2.1/2.2 Level AA does require is that **no content or functionality is lost** when a user:

- zooms text to 200% (SC 1.4.4 Resize Text),
- views the page at a width of 320 CSS px (SC 1.4.10 Reflow), or
- increases line, letter, word, and paragraph spacing (SC 1.4.12 Text Spacing).

W3C's guidance for 1.4.12 says ellipsis truncation is **acceptable only if there's a way to reveal the truncated text**. With no such way, it **fails**. Text that gets clipped or overlaps other text also fails (failure technique F104).

So you have two compliant choices:

- **(a) Wrap the text**, or
- **(b) Truncate and provide an accessible way to reveal the full text.** The reveal can be a detail pane on selection or a tooltip/popover. A tooltip must open on keyboard focus, not only on hover, and must meet SC 1.4.13 (dismissible with Esc, hoverable, persistent).

Either way, the card must still **grow without clipping** when a user overrides text spacing. That means a card height hard-coded in pixels is a risk even if you truncate.

**Is it legally required?** WCAG 2.1 AA is the technical standard in US rules such as HHS's Section 504 rule, which covers organizations that receive HHS funding:

- The compliance date for organizations with 15 or more employees was **extended from May 11, 2026 to May 11, 2027**.
- DOJ extended its ADA Title II rule in a similar way.

Whether this applies to an internal tool depends on your organization's accessibility policy. Most large organizations apply WCAG 2.1 or 2.2 AA to internal apps as well, so ask your accessibility team which standard you're audited against.

**Who is actually harmed by truncation?** Mostly not screen-reader users. CSS `text-overflow: ellipsis` only changes what's drawn on screen: the full string stays in the DOM and in the accessibility tree. The people harmed are sighted users who need to read the whole label:

- low-vision and screen-magnifier users,
- people with cognitive disabilities,
- anyone telling apart long, similar names (for example `Region-North-Store-0123-Pharmacy…` vs. `Region-North-Store-0123-Photo…`).

So this is also a plain usability problem.

**Card height can be predicted.** It's only unknown if you insist on measuring the DOM. For a known font and column width, the number of lines can be calculated. Pretext (`@chenglou/pretext`) does this without touching the DOM, and TanStack Virtual documents how to use it.

**What I recommend, in order:**

1. **Check how long the lists really get.** If a column rarely holds more than about 1–3k items, consider **dropping JS virtualization** and using CSS `content-visibility: auto` with `contain-intrinsic-size: auto <estimate>`. Wrapping then simply works, Ctrl+F works, and screen readers see the whole list.
2. **If you need virtualization at scale with wrapped text**, use **`@tanstack/angular-virtual`**, which measures dynamic heights (requires Angular 19+). Optionally give it Pretext-calculated height estimates for a stable scrollbar.
3. **If you want the API closest to CDK's**, use `@rx-angular/template/virtual-scrolling` with its `autosize` strategy.
4. **If the team won't add a dependency:** clamp cards to 2–3 lines at a **height measured at runtime** (not hard-coded in px), keep CDK's fixed-size strategy, and add an accessible reveal. This is the least change, and it's compliant if done carefully.
5. **Avoid `@angular/cdk-experimental` autosize.** It's still experimental after many years.

---

## 2. Google's answer (word for word)

The question asked was:

> "I have an Angular app based around Miller columns that show long lists of hierarchical data. They use angular-cdk for scroll virtualization. We now have a requirement to wrap text in the list cards, which will make height impossible to predict and break my angular-cdk usage. Most importantly I need to know if accessibility is some kind of accessibilty requirement or best practice. I need to know what else you think or know about this situation, potential solutions, anything relevant"

Google's answer, exactly as it was returned:

```text
Text wrapping itself is not a strict WCAG requirement—preventing loss of content is. Under WCAG 1.4.4 (Resize Text) and WCAG 1.4.12 (Text Spacing), truncating text with an ellipsis (text-overflow: ellipsis) is allowed, provided the user can access the full text via focus, activation (e.g., clicking into a detail pane), or an accessible tooltip—and there is a clear indicator that more text exists. However, if a Miller column item displays crucial distinguishing metadata that isn't shown anywhere else on click, or if zooming to 200% causes text to overlap or vanish without a reveal mechanism, wrapping becomes the safest path to compliance. [1] (https://www.w3.org/WAI/WCAG21/Understanding/resize-text.html), [2] (https://www.w3.org/TR/UNDERSTANDING-WCAG20/visual-audio-contrast-scale.html), [3] (https://www.w3.org/WAI/WCAG22/Techniques/general/G179), [4] (https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html), [5] (https://www.w3.org/TR/WCAG20-TECHS/F69)

The Technical Reality: Angular CDK & Variable Heights

Standard <cdk-virtual-scroll-viewport> only supports fixed itemSize out of the box. If you wrap text and let cards grow unpredictably, the CDK's scroll math will break, causing jumpy scrollbars, blank whitespace, or overlapping items. [1] (https://dev.to/georgii/virtual-scrolling-of-content-with-variable-height-with-angular-3a52)
You have four main architectural options to solve this, ranked from simplest to most robust:

Approach	How It Works	Pros	Cons
1. Keep Truncation + Accessible Reveal (Push back on the requirement)	Keep single-line (or fixed 2-line) clamped cards with a known pixel height, and expose full text on focus/selection or in an accessible tooltip/detail pane.	Zero changes to CDK scroll performance; rock-solid scrollbar behavior; fast visual scanning in Miller columns.	Requires stakeholder buy-in; tooltips must be keyboard-accessible (focusable, dismissible via Esc) to pass WCAG.
2. Custom VirtualScrollStrategy + ResizeObserver	Implement Angular's VirtualScrollStrategy interface. Seed items with an estimated height, observe rendered DOM nodes with ResizeObserver, cache their actual heights, and recalculate viewport offsets.	Keeps native @angular/cdk/scrolling without third-party dependencies.	Complex to write and debug; fast scrolling over unmeasured items can still cause minor scrollbar jitter.
3. Switch Virtualization Libraries	Replace CDK virtual scroll with a library built for dynamic heights, such as @tanstack/angular-virtual or @rx-angular/template (rxVirtualFor with autosize).	Built-in dynamic measurement, smooth scrollToIndex, and active maintenance compared to CDK's stalled autosize feature.	Adds a new dependency and requires refactoring your column templates.
4. @angular/cdk-experimental autosize	Import AutosizeVirtualScrollStrategy from @angular/cdk-experimental/scrolling.	Drop-in directive (autosize) on your existing cdk-virtual-scroll-viewport.	Permanently stuck in cdk-experimental; known bugs with dynamic data updates, horizontal resizing, and scrollToIndex.


Additional Accessibility & UX Considerations for Miller Columns

If you proceed with variable-height wrapped cards inside virtualized Miller columns, watch out for these secondary traps:
• 200% Zoom & Reflow (WCAG 1.4.10): At 200% text zoom or 320px viewport width, narrow Miller columns leave very little horizontal room. Wrapped words can stretch a single card to 10+ lines, pushing sibling items out of view and forcing excessive vertical scrolling. Ensure columns have a min-width and allow horizontal scrolling across columns.
• Screen Reader Virtualization Pitfall: Virtual scrolling removes off-screen DOM nodes, which breaks native browser Ctrl+F search and can confuse screen readers about total list length. Ensure your list container has role="listbox" (or role="tree" / role="grid") and explicitly set aria-setsize and aria-posinset on each card so assistive tech knows where the user is in the full dataset. [1] (https://web.dev/articles/virtualize-lists-with-angular-cdk), [2] (https://chaudharytechblog.co.in/blog/angular-virtual-scrolling-guide)
• Keyboard Focus Management: When a user navigates Miller columns with arrow keys (Up/Down within a column, Right/Left across columns), virtual scrolling can destroy a focused DOM node if it scrolls out of the buffer. Always manage active state programmatically (e.g., via aria-activedescendant or by calling scrollToIndex() before moving focus).
• Column Resizing Recalculation: If users can resize column widths or resize the browser window, wrapped text will reflow and change every card's height simultaneously. Any dynamic-height scroll strategy you use must invalidate its height cache and trigger a viewport recalculation on container resize.

Recommended Next Steps

1. Audit what happens on click/focus: If selecting a Miller column card already displays the full, unwrapped title and metadata in the next column or a detail inspector, cite WCAG 1.4.4 / 1.4.12 to your product/accessibility team. Adding an accessible hover/focus popover and ensuring aria-label holds the full string often satisfies compliance without sacrificing Miller column scanability. [1] (https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html), [2] (https://www.w3.org/TR/UNDERSTANDING-WCAG20/visual-audio-contrast-scale.html)
2. If wrapping is non-negotiable: Skip @angular/cdk-experimental. Either adopt @tanstack/angular-virtual for clean dynamic-height support or build a custom VirtualScrollStrategy backed by a ResizeObserver and a height cache keyed by node ID. [1] (https://github.com/angular/components/issues/29025), [2] (https://github.com/phhien203/ng-virtual-scroll), [3] (https://dev.to/georgii/virtual-scrolling-of-content-with-variable-height-with-angular-3a52)
Would you like to:
• See a custom VirtualScrollStrategy implementation using ResizeObserver for Angular CDK?
• Compare migrating to @tanstack/angular-virtual versus keeping CDK?
• Review the exact ARIA and keyboard patterns needed for accessible Miller columns?
```

---

## 3. My review and analysis

### 3.1 What Google got right

- **The main point is correct.** WCAG requires that no content is lost, not that text wraps.
- **CDK's built-in virtual scroll only supports a fixed item size.** The `autosize` strategy is still in `@angular/cdk-experimental`, and the v22 package still ships it as experimental.
- **TanStack Virtual and rx-angular are the right replacement libraries.**
- **Its Miller-column pitfalls are real:** focus being lost to virtualization, setting `aria-setsize`/`aria-posinset`, and recalculating heights when columns resize.

### 3.2 What's wrong, imprecise, or missing

**1. The citations point at the wrong success criterion.**

- The guidance on ellipses is in the **Understanding SC 1.4.12 (Text Spacing)** document, in a section titled "Use of ellipses." It isn't in 1.4.4.
- That section says ellipses are acceptable if the content is still available, for example through a way to reveal the truncated text on the page. Without one, it fails.
- The same document marks cut-off and overlapping text as failures (F104).
- Two of Google's links are WCAG 2.0-era documents (`UNDERSTANDING-WCAG20`, `F69`). Use the 2.1 and 2.2 Understanding documents when you cite this to your accessibility team.

**2. "Make sure `aria-label` holds the full string" is unnecessary and can cause harm.**

- If the card's text node already contains the full string and CSS only hides part of it visually, the accessible name already contains the full text.
- Adding an `aria-label` overrides the card's content for assistive tech. It can silently drop metadata that's inside the card, such as a count, a status, or a type. It can also drift out of sync with the visible text.
- Only add `aria-label` if the DOM really contains a shortened string.

**3. The native `title` attribute isn't a good reveal mechanism.**

- Browser `title` tooltips aren't reachable by keyboard or on touch devices, and they can't be styled or enlarged.
- They're technically outside the scope of SC 1.4.13 because the browser controls them, but that doesn't make them a usable way to reveal the full text.
- If you go with truncation, use a **custom tooltip or popover** that:
  - opens on hover **and** on keyboard focus,
  - can be dismissed with Esc,
  - stays open while the pointer is over it,
  - doesn't time out.
- Simpler still: rely on **selection**, which shows the full name in the next column's header or breadcrumb.

**4. "Known pixel height" (Google's option 1) is a hidden WCAG risk.**

- SC 1.4.12 tests what happens when the user forces line-height to 1.5× and adds letter and word spacing (for example with a text-spacing bookmarklet or a browser extension).
- A card with a hard-coded `height: 48px` will clip text under those overrides. That's failure F104, even with an ellipsis.
- Firefox's "Zoom text only" setting and OS-level font-size settings cause the same problem.
- The fix: **measure the card height at runtime** from a sample card and feed it to `itemSize`. See section 3.5, option E.

**5. Reflow (1.4.10) is more nuanced for Miller columns.**

- SC 1.4.10 makes an exception for "parts of the content which require two-dimensional layout for usage or meaning." A multi-column browser can arguably claim it, but the claim is debatable.
- A stronger approach is responsive: at narrow widths or high zoom, **collapse to a single column** with a back button or breadcrumb, the way mobile file browsers do.
- That also stops a 10-line wrapped card from swallowing the whole viewport, which is the scenario Google warned about.

**6. ARIA pattern details.**

- The WAI-ARIA Authoring Practices have no official Miller-columns pattern.
- Two pragmatic choices:
  - **Each column is a `listbox`** containing `option` elements, labelled by the selected parent's name (for example "Children of Region North"). Left/Right arrows move between columns.
  - **The whole widget is a `tree`.** This maps better to the hierarchy, but screen readers then expect tree semantics such as `aria-level` and `aria-expanded`.
- `aria-setsize` and `aria-posinset` go on the **`option` or `treeitem`** elements, not on the container.
- **`aria-activedescendant` only works if the referenced element exists in the DOM.** With virtualization you must keep the active item rendered: pin it in the rendered range, or scroll it into the range before you update `aria-activedescendant`.
- A **roving `tabindex`** has the same requirement: the focused element has to stay rendered.

**7. Option it missed: don't virtualize; use CSS `content-visibility: auto`.**

- `content-visibility: auto` skips layout and paint for off-screen elements, but they **stay in the DOM and in the accessibility tree**. Find-in-page (Ctrl+F) still finds them.
- Pair it with `contain-intrinsic-size: auto <estimate>`. The browser then remembers each card's last rendered height, so unknown heights are handled for you.
- Trade-off: every DOM node still exists, so memory use and initial render grow with the list size.
- It works well up to roughly a few thousand simple cards per column. Benchmark with your real data.
- Benefit: if it fits your data sizes, the "variable height breaks virtualization" problem disappears, and so do the Ctrl+F and screen-reader problems with virtualization.

**8. Option it missed: calculate heights instead of measuring them.**

- Pretext (`@chenglou/pretext`, MIT license) calculates line counts and heights from a font and a width using canvas text measurement, without reading the DOM.
- TanStack Virtual has an official guide for using Pretext to estimate row heights.
- For cards that are mostly text, this gives:
  - accurate heights before the cards render,
  - a stable scrollbar,
  - correct `scrollToIndex` to items that haven't been rendered yet.
- Your card height is then the calculated text height plus fixed padding and the height of any fixed metadata row.
- Re-calculate when the column width or font changes.
- Limitations:
  - Pretext needs `Intl.Segmenter` and canvas text measurement.
  - Measurements with the `system-ui` font are less reliable, so use a named font stack.
  - Keep a DOM-measurement fallback.

**9. Option it missed: a uniform height measured at runtime.** This is the smallest possible change and is covered as option E in section 3.5.

### 3.3 Which WCAG success criteria apply

| SC | Level | What it means for these cards |
|---|---|---|
| 1.4.4 Resize Text | AA | At 200% zoom, no text is clipped or lost. With page zoom, CSS px scale proportionally. The risk comes from text-only zoom and OS font-size settings combined with hard-coded px heights. |
| 1.4.10 Reflow | AA | At a width of 320 CSS px, no scrolling in two directions, except where the layout needs two dimensions. Collapse to a single column at narrow widths. |
| 1.4.12 Text Spacing | AA | With line-height 1.5×, paragraph spacing 2×, letter spacing 0.12em, and word spacing 0.16em, nothing is clipped or overlapping. An ellipsis is OK **only** if there's a way to reveal the text. |
| 1.4.13 Content on Hover or Focus | AA | A custom tooltip or popover that reveals the full text must be dismissible (Esc), hoverable, and persistent. |
| 2.1.1 Keyboard | A | Every item, including the reveal, can be reached and operated with the keyboard. |
| 2.4.3 Focus Order / 2.4.7 Focus Visible | A / AA | Virtualization must not drop focus or reset it to `<body>`. |
| 2.4.11 Focus Not Obscured (Minimum) | AA (2.2) | The focused card isn't hidden behind sticky headers or overlays after it's scrolled into view. |
| 4.1.2 Name, Role, Value | A | Correct roles, names, and selected/expanded states on items, plus `aria-setsize`/`aria-posinset` for virtualized lists. |

### 3.4 Legal and policy context

This is a short summary, not legal advice.

- **HHS Section 504 rule (2024):**
  - Uses WCAG 2.1 Level AA as the standard for the web content and mobile apps of organizations that receive HHS funding.
  - Applies to institutional content, which can include intranet resources.
  - An interim final rule in May 2026 moved the compliance date for organizations with 15 or more employees from **May 11, 2026 to May 11, 2027**. Organizations with fewer than 15 employees now have until **May 10, 2028**.
- **DOJ ADA Title II** (state and local government) was extended in a similar way.
- **Enforcement** in DOJ settlements has referenced WCAG 2.1 AA for years. Many organizations target **WCAG 2.2 AA** as policy.
- **Practical point:** if your app is reviewed against your organization's accessibility standard, the reviewer will use the 1.4.12 text-spacing test and the 200% zoom test. A fixed-height clamp **without** a reveal mechanism will fail both. Wrapping, or truncation **with** a reveal, will pass.

### 3.5 Implementation options, ranked

Install commands are for the app's repo. Check the app's Angular version first with `npx ng version`.

#### A. Drop virtualization and use `content-visibility: auto` (if list sizes allow)

No dependency. Remove `cdk-virtual-scroll-viewport` from the column and render the full list.

```css
.column { overflow-y: auto; }
.card {
  content-visibility: auto;
  /* The browser remembers each card's last rendered height; 64px is the first-render guess. */
  contain-intrinsic-size: auto 64px;
}
.card__title { overflow-wrap: anywhere; } /* wrap long tokens with no spaces, such as IDs and paths */
```

- **Pros:** Ctrl+F works, screen readers see the real list length, wrapping works with no extra code, and focus is never destroyed.
- **Cons:** The DOM size grows with the list size. Test the largest real column with the Chrome DevTools Performance panel.
- **Use this if:** columns are usually up to about 1–3k items.

#### B. `@tanstack/angular-virtual` (best for very large lists with wrapped text)

```bash
npm install @tanstack/angular-virtual
# optional, for calculated heights:
npm install @chenglou/pretext
```

- Requires **Angular 19 or newer** for current versions.
- The API is signal-based: `injectVirtualizer` returns signals such as `getVirtualItems` and `getTotalSize`.
- For dynamic heights, use `measureElement`, which observes each rendered card with a ResizeObserver. Alternatively, return Pretext-calculated sizes from `estimateSize`.
- Pick **one source of height per row.** TanStack's Pretext guide warns against using both `measureElement` and Pretext estimates for the same row.

Sketch, following the official "Dynamic" Angular example. Check it against the current docs before you use it.

```ts
import { Component, ElementRef, afterRenderEffect, input, viewChild, viewChildren } from '@angular/core';
import { injectVirtualizer } from '@tanstack/angular-virtual';

@Component({
  selector: 'app-miller-column',
  template: `
    <div #scrollEl class="column" role="listbox" [attr.aria-label]="label()">
      <div [style.height.px]="virtualizer.getTotalSize()" style="position:relative;width:100%">
        @for (row of virtualizer.getVirtualItems(); track row.key) {
          <div #rowEl
               class="card"
               role="option"
               [attr.data-index]="row.index"
               [attr.aria-setsize]="items().length"
               [attr.aria-posinset]="row.index + 1"
               [style.transform]="'translateY(' + row.start + 'px)'"
               style="position:absolute;top:0;left:0;width:100%">
            {{ items()[row.index].name }}
          </div>
        }
      </div>
    </div>
  `,
})
export class MillerColumnComponent {
  items = input.required<{ id: string; name: string }[]>();
  label = input.required<string>();
  scrollEl = viewChild.required<ElementRef<HTMLDivElement>>('scrollEl');
  rowEls = viewChildren<ElementRef<HTMLDivElement>>('rowEl');

  virtualizer = injectVirtualizer(() => ({
    scrollElement: this.scrollEl(),
    count: this.items().length,
    estimateSize: () => 56,   // or a Pretext-calculated height per item
    getItemKey: (i) => this.items()[i].id,
    overscan: 8,
  }));

  constructor() {
    // Measure rendered cards; the virtualizer re-measures them on resize.
    afterRenderEffect(() => {
      this.rowEls().forEach((el) => this.virtualizer.measureElement(el.nativeElement));
    });
  }
}
```

#### C. `@rx-angular/template` virtual scrolling with the `autosize` strategy

```bash
npm install @rx-angular/template @rx-angular/cdk
```

- Uses `rx-virtual-scroll-viewport` with the `autosize` attribute and `*rxVirtualFor`. This is the API closest to CDK's `cdk-virtual-scroll-viewport` and `*cdkVirtualFor`, so the template changes are mostly renames.
- The autosize strategy uses a ResizeObserver for each rendered item and repositions items when sizes change.
- It also has a `DynamicSizeVirtualScrollStrategy`, where you supply a size function. You can pair that with Pretext.
- **Good fit if:** the codebase is already RxJS-heavy or you want the smallest template change.

#### D. Custom CDK `VirtualScrollStrategy` (keeps `@angular/cdk`)

There are two ways to build it:

- **Calculated heights (simpler):** compute each item's height with Pretext, keep a running total of heights, and binary-search it to find the rendered range for any scroll offset. No ResizeObserver is needed for text-only cards. Recompute the totals when the column width changes.
- **Measured heights (what Google described):** start from estimated heights, measure rendered cards with a ResizeObserver, cache the heights by node ID, and correct the scroll offsets as you go.

Either way, you own the code: estimates, scroll anchoring, `scrollToIndex`, and data updates. Choose this only if dependencies are restricted.

#### E. Clamp to N lines at a measured height, with a reveal (least change, keeps CDK fixed size)

1. Show 2–3 lines with `line-clamp`. Every card has the same height.
2. **Measure that height at runtime** from a hidden sample card. Re-measure with a ResizeObserver when the zoom level, user stylesheet, or fonts change, and bind the result to `[itemSize]`. CDK's fixed-size strategy picks up input changes.
3. Make sure the card never sets its own `height` in px. Let the clamp plus padding define the height, so text-spacing overrides grow the sample card and therefore `itemSize`.
4. Reveal the full text by showing it in the next column's header or breadcrumb when selected, plus a focus- and hover-triggered popover that meets SC 1.4.13.

```css
.card__title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
```

```ts
// Sketch: keep itemSize in sync with the real rendered height of one sample card.
itemSize = signal(56);
private probe = viewChild.required<ElementRef<HTMLElement>>('probe'); // hidden, aria-hidden="true" sample card
constructor() {
  afterNextRender(() => {
    const ro = new ResizeObserver(([e]) =>
      this.itemSize.set(Math.ceil(e.borderBoxSize[0].blockSize)));
    ro.observe(this.probe().nativeElement);
    inject(DestroyRef).onDestroy(() => ro.disconnect());
  });
}
// template: <cdk-virtual-scroll-viewport [itemSize]="itemSize()" ...>
```

Only the hidden sample card is measured. Because every card is clamped to the same number of lines, they all have its height.

- **Pros:** Very small change, the scrollbar stays perfectly stable, and Miller columns stay easy to scan.
- **Cons:** It isn't "wrap text" as the requirement literally says. You need stakeholder agreement plus a reveal mechanism that passes an audit.

#### F. `@angular/cdk-experimental` autosize: avoid

It's been "experimental" for many years, and there are known issues with data updates, `scrollToIndex`, and resizing. Don't build on it.

### 3.6 Decision flow

1. **Is wrapping required by an accessibility audit finding, or is it a product preference?**
   - **Audit finding:** read exactly which SC it cites. If it's 1.4.12 or 1.4.4 clipping, then option E (measured clamp plus reveal) or full wrapping both fix it.
   - **Product preference:** they want to see full names. Option E may not satisfy them, so go to step 2.
2. **What's the largest real column size?**
   - **Up to about 2k items:** option A (`content-visibility`). Test performance with the largest real data set.
   - **Larger:** go to step 3.
3. **What's the Angular version?**
   - **19 or newer:** option B (TanStack), with Pretext estimates if the scrollbar jumps.
   - **Older, or you want the API closest to CDK:** option C (rx-angular).
4. **Are dependencies blocked?** Option D (custom CDK strategy using calculated heights).

### 3.7 Miller-column accessibility checklist (whichever option you choose)

- **Roles and names:**
  - Each column is `role="listbox"` with an `aria-label` naming the parent.
  - Items are `role="option"` with `aria-selected`, plus `aria-setsize` and `aria-posinset` if virtualized.
  - Or use one `tree` for the whole widget, consistently.
- **Keyboard:**
  - Up/Down move within a column; Home/End go to the first/last item.
  - Right opens the child column and focuses its first item; Left returns to the parent.
  - Type-ahead is a nice extra.
- **Focus survives virtualization:**
  - Keep the active index in component state.
  - Scroll to the index **before** moving focus or `aria-activedescendant`.
  - Never let the active item's element be removed from the DOM.
- **Selection shows the full name** of the selected item somewhere visible, such as the next column's header or a breadcrumb. That gives a reveal mechanism for free.
- **Long unbroken strings** (IDs, paths) wrap with `overflow-wrap: anywhere`.
- **Narrow widths and high zoom:** collapse to one column with a back button or breadcrumb.
- **Resize handling:** when a column's width changes, invalidate cached heights (options B, C, and D handle this through ResizeObserver or recalculation).

### 3.8 Test plan

- **Text spacing:** apply the WCAG 1.4.12 spacing values with a text-spacing bookmarklet or browser extension. Check that no text is clipped or overlapping and that reveals still work.
- **Zoom:** Chrome at 200% and 400% page zoom, and Firefox with "Zoom text only" at 200%.
- **Reflow:** test the browser window at 320 CSS px wide (1280px at 400% zoom).
- **Keyboard only:** navigate the whole hierarchy, scroll a long column with arrow keys past the rendered buffer, and confirm focus is never lost.
- **Screen readers:**
  - NVDA + Chrome on Windows and VoiceOver + Safari on macOS.
  - Check that position announcements ("12 of 4,000") are correct after scrolling far down a virtualized list.
- **Automated checks:** add `axe-core` to the e2e suite with `npm install -D @axe-core/playwright` (or `cypress-axe`). It catches role and name problems but not clipping, so the manual tests above are still needed.
- **Performance:** use the Chrome DevTools Performance panel on the largest real column, and compare before and after.

### 3.9 Questions to settle before choosing

1. What's the maximum number of items a single column can hold in production?
2. Which Angular version is the app on? (TanStack needs 19 or newer.)
3. Does selecting a card already show its full name and metadata elsewhere?
4. Is the requirement from an accessibility audit (which SC?) or from product or design?
5. Which standard does the organization audit against: WCAG 2.1 AA or 2.2 AA?
6. Are there restrictions on adding new npm dependencies?

---

## Sources

- W3C, Understanding SC 1.4.12 Text Spacing (including "Use of ellipses" and F104): https://www.w3.org/WAI/WCAG22/Understanding/text-spacing
- W3C, Understanding SC 1.4.13 Content on Hover or Focus: https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus
- W3C, Technique SCR39 (hoverable, dismissible, persistent content): https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR39
- W3C, Understanding SC 1.4.4 Resize Text: https://www.w3.org/WAI/WCAG21/Understanding/resize-text.html
- Federal Register, HHS Section 504 compliance date extension (May 11, 2026): https://www.federalregister.gov/documents/2026/05/11/2026-09266/extension-of-compliance-dates-for-nondiscrimination-on-the-basis-of-disability-accessibility-of-web
- EDUCAUSE, "DOJ and HHS Extend Web Accessibility Deadlines to 2027–2028": https://er.educause.edu/articles/2026/6/doj-and-hhs-extend-web-accessibility-deadlines-to-2027-2028
- Deque, Section 504 deadline extended: https://www.deque.com/blog/section-504-digital-accessibility-deadlines-what-every-hhs-funded-provider-must-know/
- TanStack Virtual, Angular adapter: https://tanstack.com/virtual/latest/docs/framework/angular/angular-virtual
- TanStack Virtual, Angular "Dynamic" example: https://tanstack.com/virtual/latest/docs/framework/angular/examples/dynamic
- TanStack Virtual, Text measurement with Pretext: https://tanstack.com/virtual/latest/docs/pretext
- Pretext (chenglou/pretext): https://github.com/chenglou/pretext
- rx-angular virtual scrolling (`@rx-angular/template`): https://www.npmjs.com/package/@rx-angular/template
- Angular CDK `cdk-experimental` autosize strategy (v22 type definitions): https://cdn.jsdelivr.net/npm/@angular/cdk-experimental@22.0.0/types/scrolling.d.ts
- MDN, `content-visibility`: https://developer.mozilla.org/en-US/docs/Web/CSS/content-visibility
- Nolan Lawson, "Improving rendering performance with CSS content-visibility": https://nolanlawson.com/2024/09/18/improving-rendering-performance-with-css-content-visibility/
- Chrome for Developers, "Defer rendering heavy content": https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content
