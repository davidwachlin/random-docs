// Presses Tab through the current page state, then the arrow keys, Home and End inside widgets,
// and records where focus goes and whether it can be seen.
// Use it from a Playwright test (keyboard-capture.spec.ts) or with playwright-cli (keyboard-capture.cli.mts).
// This file must stay self-contained (type-only imports) so playwright-cli can run it.
import type { Frame, Page } from '@playwright/test';

export interface KeyboardCaptureOptions {
  /** Folder for the images. */
  outDir?: string;
  /** Stop after this many Tab stops. */
  maxStops?: number;
  /** Wait at least this long after each key press. Raise it above the app's loading time if moving to an item loads data. */
  settleMs?: number;
  /** Pixels around the element in close-ups. */
  padding?: number;
  /**
   * Also press the arrow keys, Home and End inside lists, trees, tabs, radio groups, menus, toolbars and grids.
   * On by default. This can change the page: many widgets select an item as soon as it gets focus.
   * Set it to false for Tab only.
   */
  arrowKeys?: boolean;
  /** Stop after this many items in each widget. */
  maxItems?: number;
}

/** 'stays after blur': an outline is drawn, but it also remains when focus moves away, so check it by eye. */
export type Indicator = 'visible change' | 'none visible' | 'stays after blur' | 'off screen' | 'unknown';

/** One element with focus: a Tab stop, or an item reached with the arrow keys. */
export interface FocusStop {
  n: number;
  /** File names, relative to the folder that holds report.json. */
  images: { page: string; focused: string | null; unfocused: string | null };
  /** Role, name and states as the browser exposes them, e.g. `button "Save"`. Inside an iframe, this describes the control in it. */
  aria: string;
  selector: string;
  /** Nearest component host, skipping Angular CDK and Material elements. */
  component: string | null;
  tag: string;
  focus: {
    indicator: Indicator;
    /** Pixels that focusing this element changed. Changes caused by neighbouring elements are left out. */
    changedPixels: number | null;
    /** Median contrast between focused and unfocused colors of those pixels (1 to 21). */
    changeContrast: number | null;
    outline: string;
    boxShadow: string;
    /** Element covering the middle of the focused element, e.g. a sticky header. */
    coveredBy: string | null;
  };
  /** Position in the viewport when focused, and the scroll of the page plus any panels around it. */
  box: { x: number; y: number; width: number; height: number };
  scroll: { x: number; y: number };
}

export interface TabStop extends FocusStop {
  tabindex: string | null;
  /** Set when focus moved up, or left on the same row. Worth a look, not always wrong. */
  jump: 'up' | 'left' | null;
}

/** What the arrow keys did in one widget. */
export interface ArrowWidget {
  /** The Tab stop the walk started from. */
  tabStop: number;
  role: string;
  name: string;
  selector: string;
  /** The key used to go through the items. */
  key: string;
  /** Items in the widget, from aria-setsize or the page. Null when it can't be counted (grids, toolbars, lists that only draw some rows). */
  itemCount: number | null;
  end: { reason: 'last item' | 'wrapped' | 'max items' | 'stopped early' | 'no movement' | 'left widget' | 'focus lost' | 'failed'; detail: string };
  /** Where focus went for each other key. These are facts, not verdicts: not every widget needs every key. */
  keys: Record<string, string>;
  /** Likely bugs. Empty means none found. */
  problems: string[];
  /** File name of this widget's contact sheet. */
  contactSheet: string | null;
  items: FocusStop[];
}

export interface KeyboardReport {
  /** Goes up when a field is renamed or removed. */
  schemaVersion: 1;
  url: string;
  title: string;
  capturedAt: string;
  browser: string;
  viewport: { width: number; height: number };
  startedInDialog: boolean;
  end: { reason: 'left page' | 'returned to start' | 'possible trap' | 'max stops'; detail: string };
  /** notCompared: stops whose focus change couldn't be measured. Check those images by eye. */
  counts: { stops: number; noVisibleIndicator: number; staysAfterBlur: number; notCompared: number; noName: number; covered: number; jumps: number; arrowProblems: number };
  overview: string;
  contactSheet: string;
  stops: TabStop[];
  /** Elements with a pointer cursor that Tab never reached. */
  clickableNotReached: { selector: string; text: string }[];
  /** Options, menu items, tabs and so on that share a widget with a Tab stop. With arrowKeys on, see arrowWidgets. */
  arrowKeyItems: number;
  /** What the arrow keys did in each widget. Empty when arrowKeys is off. */
  arrowWidgets: ArrowWidget[];
  /** Tab stops whose arrow keys weren't tried, and why. Test these by hand. */
  arrowSkipped: { tabStop: number; reason: string }[];
}

export async function captureKeyboard(page: Page, options: KeyboardCaptureOptions = {}): Promise<KeyboardReport> {
  const { outDir = 'keyboard-capture', maxStops = 100, settleMs = 50, padding = 24, arrowKeys = true, maxItems = 20 } = options;
  type Look = Omit<TabStop, 'n' | 'images' | 'aria' | 'jump'>;
  type Shots = { page: Buffer; focused: Buffer | null; unfocused: Buffer | null };
  type Win = Window & { __tab?: {
    stops: Element[]; sel: (e: Element) => string; panels: (e: Element) => Element[]; up: (e: Element) => Element | null; scrolls: [Element, number, number][][]; dialog: Element | null;
    look: (e: Element) => { info: Look; around: [Element, number, number][] };
    widgets: { el: Element; selector: string; items: (widget: Element) => Element[] }[]; widget: (w: number) => Element; itemScrolls: [Element, number, number][][]; ids: Map<Element, number>;
  } };
  type Raw = Look & { seen: number; last: number; multi: boolean };

  // Start at the top of the page, or at the current focus if a dialog is open.
  const startedInDialog = await page.evaluate(() => {
    // Unique within its document or shadow root; ' >> ' steps into a shadow root (Playwright syntax).
    const sel = (e: Element): string => {
      const root = e.getRootNode() as Document | ShadowRoot;
      const only = (css: string) => root.querySelectorAll(css).length === 1;
      const parts: string[] = [];
      for (let n: Element | null = e; n; n = n.parentElement) {
        const id = n.id && `#${CSS.escape(n.id)}`;
        if (id && only(id)) { parts.unshift(id); break; }
        const tag = CSS.escape(n.tagName.toLowerCase());
        const same = [...(n.parentNode?.children ?? [])].filter(c => c.tagName === n!.tagName);
        parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(n) + 1})` : tag);
        if (n === document.body) break;
      }
      const css = parts.join(' > ');
      return root instanceof ShadowRoot ? `${sel(root.host)} >> ${css}` : css;
    };
    const up = (e: Element): Element | null => e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null);
    // Everything that can scroll around an element, including the page itself.
    const panels = (e: Element): Element[] => {
      const out: Element[] = [];
      for (let n = up(e); n; n = up(n)) {
        if (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth) out.push(n);
      }
      return out;
    };
    // Everything recorded about one element.
    const look = (el: Element) => {
      const around = panels(el).map((e): [Element, number, number] => [e, e.scrollLeft, e.scrollTop]);
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const covered = top && !el.contains(top) && !top.contains(el) && !top.shadowRoot && !(top instanceof HTMLLabelElement);
      let host: Element | null = el;
      while (host && !/^(?!CDK-|MAT-).+-/.test(host.tagName)) host = up(host);
      const info: Look = {
        selector: sel(el), component: host?.tagName.toLowerCase() ?? null,
        tag: el.tagName.toLowerCase(), tabindex: el.getAttribute('tabindex'),
        focus: {
          indicator: 'unknown', changedPixels: null, changeContrast: null,
          outline: cs.outlineStyle === 'none' ? 'none' : `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`,
          boxShadow: cs.boxShadow, coveredBy: covered ? sel(top) : null,
        },
        box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
        scroll: { x: Math.round(around.reduce((n, a) => n + a[1], 0)), y: Math.round(around.reduce((n, a) => n + a[2], 0)) },
      };
      return { info, around };
    };
    // A widget, found again by its selector if the page has redrawn it since.
    const widget = (w: number): Element => {
      const it = (window as Win).__tab!.widgets[w];
      if (!it.el.isConnected) {
        let root: Document | ShadowRoot = document, el: Element | null = null;
        for (const part of it.selector.split(' >> ')) { el = root.querySelector(part); if (el?.shadowRoot) root = el.shadowRoot; }
        if (el) it.el = el;
      }
      return it.el;
    };
    const dialog = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')]
      .filter(d => d.getClientRects().length > 0)
      // Only modal dialogs, or ones the user is in. A cookie banner is just part of the page.
      .filter(d => d.matches(':modal') || d.getAttribute('aria-modal') === 'true' || d.contains(document.activeElement)).pop() ?? null;
    (window as Win).__tab = { stops: [], sel, panels, up, scrolls: [], dialog, look, widgets: [], widget, itemScrolls: [], ids: new Map() };
    if (dialog) return true;
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    // tabindex 1, first in the page: the next Tab goes where it would on a fresh load.
    const s = document.createElement('span');
    s.id = '__tabStart'; s.tabIndex = 1; s.style.cssText = 'position:fixed;opacity:0';
    document.body.prepend(s); s.focus();
    return false;
  });

  const read = (): Promise<Raw | null> => page.evaluate(() => {
    const t = (window as Win).__tab!;
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    // These hold several Tab stops inside one element, so a repeat is normal.
    const multi = ['IFRAME', 'VIDEO', 'AUDIO'].includes(el.tagName)
      || (el instanceof HTMLInputElement && /date|time|month|week/.test(el.type));
    const seen = t.stops.lastIndexOf(el), last = t.stops.length - 1;
    const { info, around } = t.look(el);
    if (seen === -1 || (multi && seen === last)) { t.stops.push(el); t.scrolls.push(around); }
    return { seen, last, multi, ...info };
  });

  // Wait at least settleMs, then until transitions and scrolling have stopped (2 seconds at most).
  const settle = async () => {
    await page.waitForTimeout(settleMs);
    await page.evaluate(async () => {
      const frame = () => new Promise(done => requestAnimationFrame(done));
      const state = () => {
        const r = document.activeElement?.getBoundingClientRect();
        const moving = document.getAnimations().some(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity);
        return moving ? null : `${scrollX},${scrollY},${r?.x},${r?.y},${r?.width},${r?.height}`;
      };
      const limit = performance.now() + 2000;
      for (let last: string | null = null, still = 0; still < 3 && performance.now() < limit;) {
        await frame();
        const now = state();
        still = now !== null && now === last ? still + 1 : 0;
        last = now;
      }
    });
  };
  // Endless animations are paused in the images, so a spinner isn't mistaken for a focus indicator.
  const shoot = (path?: string, clip?: { x: number; y: number; width: number; height: number }) =>
    page.screenshot({ path, clip, animations: 'disabled' });

  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const clipFor = ({ box }: Pick<FocusStop, 'box'>) => {
    const x = Math.max(0, box.x - padding), y = Math.max(0, box.y - padding);
    const width = Math.min(viewport.width, box.x + box.width + padding) - x;
    const height = Math.min(viewport.height, box.y + box.height + padding) - y;
    return width > 1 && height > 1 ? { x, y, width, height } : null;
  };

  const cleanAria = (yaml: string) => yaml.split('\n')[0].replace(/^- /, '').replace(/^'(.*)':?.*$/, (_, t: string) => t.replace(/''/g, "'"))
    .replace(/ \[active\]/, '').replace(/^(\w+ "(?:[^"\\]|\\.)*"[^:]*):.*$/, '$1').replace(/:$/, '').slice(0, 200);
  const photograph = async (id: string, clip: ReturnType<typeof clipFor>): Promise<Shots> => ({
    page: await shoot(`${outDir}/${id}.png`),
    focused: clip && await shoot(`${outDir}/${id}-focused.png`, clip),
    unfocused: null,
  });
  // The same close-up without focus. `kind` says which list of scroll positions to put back first.
  const photographUnfocused = async (list: FocusStop[], shots: Shots[], kind: 'scrolls' | 'itemScrolls') => {
    await page.evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      (el as HTMLElement | null)?.blur();
    });
    for (const [i, s] of list.entries()) {
      const clip = clipFor(s);
      if (!clip) { s.focus.indicator = 'off screen'; continue; }
      const same = await page.evaluate(({ i, kind }) => {
        const t = (window as Win).__tab!;
        for (const [e, left, top] of t[kind][i]) e.scrollTo({ left, top, behavior: 'instant' });
        // The element may move or hide without focus (a skip link does), and that's a visible change.
        // It can't be compared if it's gone or its panel no longer scrolls to the same place.
        return (kind === 'itemScrolls' || t.stops[i].isConnected)
          && t[kind][i].every(([e, left, top]) => e.isConnected && Math.abs(e.scrollLeft - left) <= 1 && Math.abs(e.scrollTop - top) <= 1);
      }, { i, kind });
      if (!same) continue;
      await settle();
      s.images.unfocused = s.images.page.replace('.png', '-unfocused.png');
      shots[i].unfocused = await shoot(`${outDir}/${s.images.unfocused}`, clip);
    }
  };

  // 1. Walk
  const stops: TabStop[] = [];
  const shots: Shots[] = [];
  let end: KeyboardReport['end'] = { reason: 'max stops', detail: `stopped at the ${maxStops}-stop limit` };
  for (let i = 0; i < maxStops; i++) {
    const useCurrent = startedInDialog && i === 0;
    if (!useCurrent) await page.keyboard.press('Tab');
    if (i === 0) await page.evaluate(() => document.getElementById('__tabStart')?.remove());
    await settle();
    const raw = await read();
    if (!raw) {
      if (useCurrent) continue;
      end = { reason: 'left page', detail: 'focus left the page after the last stop' };
      break;
    }
    const { seen, last, multi, ...stop } = raw;
    if (seen !== -1 && !(multi && seen === last)) {
      // Back at stop 1 is normal if everything was visited. If not, the first controls trap focus.
      const missed = seen > 0 || stops.length === 1 && !startedInDialog || await page.evaluate(() => {
        const { stops, dialog } = (window as Win).__tab!;
        return [...(dialog ?? document).querySelectorAll<HTMLElement>('a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable]')]
          .some(e => e.tabIndex >= 0 && !e.matches(':disabled,[type="radio"],[inert] *,.cdk-focus-trap-anchor') && e.checkVisibility({ visibilityProperty: true }) && !stops.includes(e));
      });
      end = !missed
        ? { reason: 'returned to start', detail: 'focus returned to stop 1' }
        : { reason: 'possible trap', detail: `after stop ${stops.length}, focus went back to stop ${seen + 1}` };
      break;
    }
    const n = stops.length + 1, id = String(n).padStart(3, '0'), clip = clipFor(stop);
    const describe = (where: Page | Frame) => where.locator(':focus').last().ariaSnapshot({ timeout: 500 }).catch(() => '');
    let aria = '';
    if (stop.tag === 'iframe') {
      const handle = await page.locator(stop.selector).elementHandle({ timeout: 500 }).catch(() => null);
      const frame = await handle?.contentFrame(), title = await handle?.getAttribute('title');
      aria = (frame && await describe(frame)) || `- iframe${title ? ` ${JSON.stringify(title)}` : ''}`;
    } else aria = await describe(page);
    const prev = stops.at(-1);
    const y = stop.box.y + stop.scroll.y, prevY = prev ? prev.box.y + prev.scroll.y : 0;
    const jump = !prev || prev.selector === stop.selector ? null
      : y + stop.box.height <= prevY ? 'up'
      : y < prevY + prev.box.height && stop.box.x + stop.box.width <= prev.box.x ? 'left' : null;
    shots.push(await photograph(id, clip));
    stops.push({ n, images: { page: `${id}.png`, focused: clip && `${id}-focused.png`, unfocused: null }, aria: cleanAria(aria), ...stop, jump });
  }

  // 2. The same close-ups without focus
  await photographUnfocused(stops, shots, 'scrolls');

  // 3. Clickable elements Tab never reached, then the overview with numbers drawn on the page
  const { clickableNotReached, arrowKeyItems } = await page.evaluate(() => {
    const { stops, sel, dialog } = (window as Win).__tab!;
    const pointer = (e: Element | null) => !!e && getComputedStyle(e).cursor === 'pointer';
    const missed = [...(dialog ?? document.body).querySelectorAll('*')]
      .filter(e => pointer(e) && !pointer(e.parentElement) && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getClientRects().length > 0 && !e.closest('label,[inert]'))
      .filter(e => !stops.some(s => s.contains(e) || e.contains(s)));
    // Items inside a widget that has a Tab stop are normally reached with arrow keys.
    const inWidget = (e: Element) => {
      const group = e.closest('[role="toolbar"],[role="grid"],[role="treegrid"]');
      if (group && stops.some(s => group.contains(s))) return true;
      const item = e.closest('[role="option"],[role^="menuitem"],[role="tab"],[role="treeitem"],[role="radio"]');
      const widget = item?.closest('[role="listbox"],[role="menu"],[role="menubar"],[role="tablist"],[role="tree"],[role="radiogroup"]');
      return !!widget && stops.some(s => widget.contains(s));
    };
    return {
      arrowKeyItems: missed.filter(inWidget).length,
      clickableNotReached: missed.filter(e => !inWidget(e)).slice(0, 50)
        .map(e => ({ selector: sel(e), text: (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60) })),
    };
  });
  // Solid circle: the element is there. Hollow circle: it's scrolled out of view inside a panel,
  // so the number sits on the nearest edge of that panel.
  await page.evaluate(boxes => {
    const t = (window as Win).__tab!;
    for (const list of t.scrolls) for (const [e] of list) e.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    const pts = t.stops.map((el, i) => {
      const r = el.isConnected && el.getClientRects().length ? el.getBoundingClientRect() : boxes[i];
      let { x, y } = r;
      for (const p of t.panels(el)) {
        if (p === document.documentElement || p === document.body || getComputedStyle(p).overflow === 'visible') continue;
        const b = p.getBoundingClientRect();
        x = Math.min(Math.max(x, b.left), b.right); y = Math.min(Math.max(y, b.top), b.bottom);
      }
      return { x: Math.max(x, 12), y: Math.max(y, 12), hidden: Math.abs(x - r.x) > 2 || Math.abs(y - r.y) > 2 };
    });
    const d = document.createElement('div');
    d.id = '__tabOverlay';
    d.style.cssText = 'position:absolute;left:0;top:0;z-index:2147483647;pointer-events:none';
    // Built with DOM calls, because pages that enforce Trusted Types block innerHTML.
    const add = (parent: Element, tag: string, attrs: Record<string, string | number>, text = '') => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      e.textContent = text; parent.append(e);
      return e;
    };
    const pink = '#c2185b', { scrollWidth: width, scrollHeight: height } = document.documentElement;
    const svg = add(d, 'svg', { width, height });
    add(svg, 'polyline', { points: pts.map(p => `${p.x},${p.y}`).join(' '), fill: 'none', stroke: pink, 'stroke-width': 2, 'stroke-dasharray': '6 4' });
    pts.forEach((p, i) => {
      add(svg, 'circle', { cx: p.x, cy: p.y, r: 11, stroke: pink, 'stroke-width': 2, fill: p.hidden ? '#fff' : pink });
      add(svg, 'text', { x: p.x, y: p.y + 4, fill: p.hidden ? pink : '#fff', 'font-size': 12, 'font-family': 'Arial', 'font-weight': 'bold', 'text-anchor': 'middle' }, String(i + 1));
    });
    document.body.append(d);
  }, stops.map(s => s.box));
  await page.screenshot({ path: `${outDir}/overview.png`, fullPage: true, animations: 'disabled' });
  await page.evaluate(() => document.getElementById('__tabOverlay')?.remove());

  // 4. Arrow keys, Home and End inside widgets
  const arrowWidgets: ArrowWidget[] = [], itemShots: Shots[][] = [];
  let arrowSkipped: KeyboardReport['arrowSkipped'] = [];
  if (arrowKeys) {
    const { plan, skipped } = await page.evaluate(() => {
      const t = (window as Win).__tab!;
      const child: Record<string, string> = {
        listbox: '[role="option"]', tree: '[role="treeitem"]', tablist: '[role="tab"]', radiogroup: '[role="radio"],input[type="radio"]',
        menu: '[role^="menuitem"]', menubar: '[role^="menuitem"]', toolbar: '', grid: '', treegrid: '',
      };
      const shown = (e: Element) => e.checkVisibility({ visibilityProperty: true }) && !e.matches(':disabled,[aria-disabled="true"]');
      const found: { stop: number; role: string; name: string; selector: string; keys: string[]; itemCount: number | null; partial: boolean }[] = [];
      const skipped: { tabStop: number; reason: string }[] = [];
      t.stops.forEach((stop, i) => {
        // In these, the arrow keys belong to the control itself.
        const own = stop.matches('iframe') ? 'content of an iframe' : stop.matches('select,[role="combobox"]') ? 'dropdown or combobox'
          : stop.matches('[role="slider"],[role="spinbutton"],input[type="range"],input[type="number"]') ? 'slider or number field' : '';
        if (own && !skipped.some(s => t.stops[s.tabStop - 1] === stop)) skipped.push({ tabStop: i + 1, reason: own });
        if (own || stop.matches('textarea,[contenteditable],input:not([type="radio"],[type="checkbox"],[type="button"],[type="submit"],[type="reset"])')) return;
        let el: Element | null = stop, items: ((widget: Element) => Element[]) | null = null;
        while (el && !((el.getAttribute('role') ?? '') in child)) el = t.up(el);
        let role = el?.getAttribute('role') ?? '';
        if (!el && stop instanceof HTMLInputElement && stop.type === 'radio' && stop.name) {
          const all = () => [...(stop.getRootNode() as Document).querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(r => r.name === stop.name && r.form === stop.form);
          for (el = stop; el && !all().every(r => el!.contains(r));) el = t.up(el);
          role = 'radiogroup'; items = () => all().filter(shown);
        }
        if (!el || t.widgets.some(w => w.el === el)) return;
        const widget = el;
        // Items of a nested menu or tree belong to that one, except that a tree's groups are part of the tree.
        items ??= widget => child[role] ? [...widget.querySelectorAll(child[role])].filter(e => shown(e) && e.parentElement?.closest(`[role="${role}"],[role="menu"]`) === widget) : [];
        const all = items(widget);
        if (child[role] && !all.length) return;
        t.widgets.push({ el: widget, selector: t.sel(widget), items });
        const vertical = widget.getAttribute('aria-orientation') ?? (['tablist', 'toolbar', 'menubar'].includes(role) ? 'horizontal' : 'vertical');
        const keys = vertical === 'horizontal' ? ['ArrowRight', 'ArrowDown'] : ['ArrowDown', 'ArrowRight'];
        const size = role === 'listbox' ? Number(all[0]?.getAttribute('aria-setsize')) : 0;
        // A virtual list draws only some rows, so the scrolling area is much taller than the rows in it.
        const box = all[0] && [widget, ...t.panels(all[0])].find(p => p.contains(all[0]) && p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY));
        const partial = role === 'listbox' && !!box && (widget.contains(box) || box.matches('cdk-virtual-scroll-viewport')) && all.reduce((n, e) => n + e.getBoundingClientRect().height, 0) < box.scrollHeight * 0.6
          && all.every(e => e.getBoundingClientRect().height > 0);
        const by = widget.getAttribute('aria-labelledby')?.split(/\s+/).map(id => (widget.getRootNode() as Document).getElementById(id)?.textContent?.trim()).join(' ');
        const legend = widget.matches('fieldset') ? widget.querySelector('legend')?.textContent?.trim() : '';
        found.push({ stop: i, role, name: widget.getAttribute('aria-label') || by || legend || '', selector: t.sel(widget), keys, itemCount: child[role] ? size > 0 ? size : partial ? null : all.length : null, partial: partial && !(size > 0) });
      });
      return { plan: found, skipped };
    });
    arrowSkipped = skipped;

    /** Where focus is now, seen from widget w. */
    const where = (w: number) => page.evaluate(({ w, partial }) => {
      const t = (window as Win).__tab!, widget = t.widget(w), { items } = t.widgets[w];
      let at = document.activeElement;
      while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
      if (!at || at === document.body || at === document.documentElement) return { place: 'lost' as const };
      // Some widgets keep focus on the container and point at the active item instead.
      const id = at.getAttribute('aria-activedescendant');
      const item = id ? (at.getRootNode() as Document).getElementById(id) : at;
      if (!item) return { place: 'lost' as const };
      let inside: Element | null = item;
      while (inside && inside !== widget) inside = t.up(inside);
      if (item === widget) return { place: 'container' as const };
      if (!t.ids.has(item)) t.ids.set(item, t.ids.size);
      // Virtual lists reuse elements for other items, so the element alone doesn't identify an item.
      const pos = item.getAttribute('role') === 'option' ? item.getAttribute('aria-posinset') : null;
      // The list is part of the key, because item 1 of the next column is a different item.
      const key = pos ? `pos ${pos} of ${t.sel(item.closest('[role="listbox"]') ?? item)}` : `${t.ids.get(item)} ${(item.textContent ?? '').trim().slice(0, 60)}`;
      const size = Number(item.getAttribute('aria-setsize')), all = items(widget);
      // In a list that draws only some rows, the scroll position shows whether there are more above or below.
      const box = partial ? [widget, ...t.panels(item)].find(p => p.contains(item) && p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) : null;
      const r = item.getBoundingClientRect(), above = box ? r.top - box.getBoundingClientRect().top + box.scrollTop : 0;
      return {
        // Place in the list, to notice skipped items. Disabled items may be skipped, so they don't count.
        order: pos ? Number(pos) - [...widget.querySelectorAll('[aria-disabled="true"][aria-posinset]')].filter(e => Number(e.getAttribute('aria-posinset')) < Number(pos)).length
          : box ? Math.round(above / r.height) : all.includes(item) ? all.indexOf(item) : null,
        place: inside ? 'item' as const : 'outside' as const, key, expanded: item.getAttribute('aria-expanded'), selector: t.sel(item),
        isFirst: pos ? Number(pos) === 1 : box ? above < r.height : all.length ? all[0] === item : null,
        isLast: pos && size > 0 ? Number(pos) === size : box ? above + r.height * 2 > box.scrollHeight : all.length ? all.at(-1) === item : null,
      };
    }, { w, partial: plan[w].partial });
    type Where = Awaited<ReturnType<typeof where>>;
    const ariaOf = async (at: Where) => at.selector ? cleanAria(await page.locator(at.selector).first().ariaSnapshot({ timeout: 500 }).catch(() => '')) || at.selector : '';
    /** Arrive at the widget with a real Tab press, as a person does. Some widgets ignore the first arrow key after a script sets focus. */
    const goTo = async (stop: number, w: number) => {
      const usable = await page.evaluate(({ stop, w }) => {
        const t = (window as Win).__tab!, widget = t.widget(w);
        if (!widget.isConnected || !widget.checkVisibility({ visibilityProperty: true })) return false;
        // Start from the control before it. In a dialog, the one before the first is the last.
        const before = t.stops[stop - 1] ?? (t.dialog && t.stops.length > 1 ? t.stops.at(-1) : null);
        if (before?.isConnected && !widget.contains(before)) (before as HTMLElement).focus();
        else {
          (document.activeElement as HTMLElement | null)?.blur();
          const s = document.createElement('span');
          s.id = '__tabStart'; s.tabIndex = -1; s.style.cssText = 'position:fixed;opacity:0';
          widget.before(s); s.focus();
        }
        return true;
      }, { stop, w });
      if (!usable) return false;
      let at: Where | null = null;
      for (let i = 0; i < 4 && at?.place !== 'item' && at?.place !== 'container'; i++) {
        await page.keyboard.press('Tab');
        await page.evaluate(() => document.getElementById('__tabStart')?.remove());
        await settle();
        at = await where(w);
      }
      if (at?.place === 'item' || at?.place === 'container') return true;
      // Tab didn't get there, so set focus directly.
      const ok = await page.evaluate(w => {
        const t = (window as Win).__tab!, widget = t.widget(w);
        const e = [widget, ...widget.querySelectorAll('*')].find(n => (n as HTMLElement).tabIndex >= 0 && n.checkVisibility({ visibilityProperty: true }));
        (e as HTMLElement | undefined)?.focus();
        return !!e;
      }, w);
      await settle();
      return ok;
    };
    const opposite: Record<string, string> = { ArrowDown: 'ArrowUp', ArrowRight: 'ArrowLeft' };

    for (const [w, { stop, role, name, selector, keys, itemCount, partial }] of plan.entries()) {
      const items: FocusStop[] = [], shotsHere: Shots[] = [], visited: string[] = [], problems: string[] = [];
      const widget: ArrowWidget = { tabStop: stop + 1, role, name, selector, key: keys[0], itemCount, end: { reason: 'max items', detail: `stopped at the ${maxItems}-item limit` }, keys: {}, problems, contactSheet: null, items };
      arrowWidgets.push(widget); itemShots.push(shotsHere);
      const prefix = `${String(stop + 1).padStart(3, '0')}-arrow`;
      const press = async (key: string) => { await page.keyboard.press(key); await settle(); return where(w); };
      const record = async (at: Where) => {
        const info = await page.evaluate(selector => {
          const t = (window as Win).__tab!;
          let root: Document | ShadowRoot = document, el: Element | null = null;
          for (const part of selector.split(' >> ')) { el = root.querySelector(part); if (el?.shadowRoot) root = el.shadowRoot; }
          const { info: { tabindex: _, ...info }, around } = t.look(el!);
          t.itemScrolls.push(around);
          return info;
        }, at.selector!);
        const n = items.length + 1, id = `${prefix}-${String(n).padStart(2, '0')}`, clip = clipFor(info);
        const aria = await ariaOf(at);
        shotsHere.push(await photograph(id, clip));
        items.push({ n, images: { page: `${id}.png`, focused: clip && `${id}-focused.png`, unfocused: null }, aria, ...info });
        visited.push(at.key!);
      };
      try {
        await page.evaluate(() => { (window as Win).__tab!.itemScrolls = []; });
        if (!await goTo(stop, w)) { widget.end = { reason: 'failed', detail: 'the Tab stop is no longer on the page' }; problems.push(widget.end.detail); continue; }
        let at = await where(w);
        if (at.place === 'item') await record(at);
        if (partial) problems.push('only some rows are in the page, and they have no aria-setsize and aria-posinset, so screen readers can\'t tell how long the list is');
        for (let first = true; items.length < maxItems; first = false) {
          const from = at;
          at = await press(widget.key);
          const still = (a: Where) => a.place === 'container' || a.key === from.key && a.place === 'item';
          // Nothing happened on the first press: the widget may use the other direction.
          if (first && still(at) && ['listbox', 'tablist', 'radiogroup', 'toolbar', 'grid'].includes(role)) {
            at = await press(keys[1]);
            if (!still(at) && at.place === 'item') widget.key = keys[1];
          }
          if (at.place === 'lost') { widget.end = { reason: 'focus lost', detail: `focus disappeared after item ${items.length}` }; break; }
          if (at.place === 'outside') { widget.end = { reason: 'left widget', detail: `focus went to ${await ariaOf(at)} after item ${items.length}` }; break; }
          if (still(at)) {
            widget.end = items.length < 2 && (itemCount ?? 2) > 1 ? { reason: 'no movement', detail: `${keys.join(' and ')} didn't move to another item` }
              : at.isLast === false ? { reason: 'stopped early', detail: `stopped at item ${items.length}, but it isn't the last one` }
              : { reason: 'last item', detail: `stopped at the last item after ${items.length}` };
            break;
          }
          if (visited.includes(at.key!)) {
            const back = visited.indexOf(at.key!);
            widget.end = back > 0 ? { reason: 'stopped early', detail: `after item ${items.length}, focus went back to item ${back + 1}` }
              : itemCount !== null && items.length < itemCount ? { reason: 'stopped early', detail: `went back to the first item after ${items.length} of ${itemCount}` }
              : { reason: 'wrapped', detail: `returned to the first item after ${items.length}` };
            break;
          }
          if (from.place === 'item' && from.order != null && at.order != null && at.order - from.order > 1) {
            problems.push(`${widget.key} skipped ${at.order - from.order - 1} item(s) after item ${items.length}`);
          }
          await record(at);
        }
        if (['no movement', 'stopped early', 'focus lost', 'left widget'].includes(widget.end.reason)) problems.push(widget.end.detail);

        // The other keys, one at a time
        if (items.length > 1 && !['focus lost', 'left widget'].includes(widget.end.reason)) {
          const describe = async (from: Where, to: Where) => to.place === 'lost' ? 'focus lost' : to.place === 'container' || to.key === from.key ? (to.expanded !== from.expanded ? to.expanded === 'true' ? 'opened the item' : 'closed the item' : 'no change')
            : `${to.place === 'outside' ? 'left the widget, to ' : ''}${await ariaOf(to)}`;
          const tryKey = async (key: string) => { const from = await where(w), to = await press(key); widget.keys[key] = await describe(from, to); return to; };
          const back = opposite[widget.key], here = await where(w), index = visited.indexOf(here.key!);
          const to = await tryKey(back);
          if (index > 0 && to.key !== visited[index - 1]) problems.push(`${back} didn't return to the previous item (${widget.keys[back]})`);
          if (to.place !== 'item') await goTo(stop, w);
          for (const key of ['Home', 'End']) {
            const from = await where(w), to = await tryKey(key);
            if (to.place !== 'item') await goTo(stop, w);
            // Not supporting the key is allowed. Moving to the wrong item is a bug, and common in virtual lists.
            else if (to.key !== from.key && (key === 'Home' ? to.isFirst : to.isLast) === false) problems.push(`${key} went to ${widget.keys[key]}, which isn't the ${key === 'Home' ? 'first' : 'last'} item`);
          }
          if ((await press('Home')).place !== 'item') await goTo(stop, w);
          const across = Object.keys(opposite).find(k => k !== widget.key)!;
          for (const key of [across, opposite[across]]) {
            const went = await tryKey(key);
            if (went.place === 'lost') { await goTo(stop, w); }
          }
          for (const [key, result] of Object.entries(widget.keys)) if (result === 'focus lost') problems.push(`focus disappeared after ${key}`);
        }
        await photographUnfocused(items, shotsHere, 'itemScrolls');
      } catch (e) {
        widget.end = { reason: 'failed', detail: `couldn't finish: ${String(e).split('\n')[0]}` };
        problems.push(widget.end.detail);
      }
    }
  }
  await page.evaluate(() => { delete (window as Win).__tab; }).catch(() => {});

  // 5. Compare close-ups and build the contact sheets in a temporary tab
  const src = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 1500, height: 900 });
  const compare = async (stops: FocusStop[], shots: Shots[]) => { for (const [i, s] of stops.entries()) {
    const { focused, unfocused } = shots[i];
    if (!focused || !unfocused) continue;
    // The previous stop's screenshot shows this element before it had focus. A pixel counts only if it
    // differs from both references, so a ring on a neighbour in either one isn't counted.
    const prev = stops[i - 1], clip = clipFor(s)!;
    const before = prev && prev.scroll.x === s.scroll.x && prev.scroll.y === s.scroll.y && prev.selector !== s.selector
      ? shots[i - 1].page : null;
    const diff = await sheet.evaluate(async ({ focused, unfocused, before, clip }) => {
      const load = async (u: string) => { const img = new Image(); img.src = u; await img.decode(); return img; };
      const f = await load(focused), scale = f.width / clip.width;
      const read = (img: HTMLImageElement, x = 0, y = 0) => {
        const c = document.createElement('canvas'); c.width = f.width; c.height = f.height;
        const g = c.getContext('2d')!; g.drawImage(img, -x, -y);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const a = read(f), b = read(await load(unfocused));
      const c = before ? read(await load(before), clip.x * scale, clip.y * scale) : null;
      // Differences of 8 or less out of 255 can't be seen, and browsers produce them at random.
      const same = (d: Uint8ClampedArray, p: number) => [0, 1, 2].every(j => Math.abs(a[p + j] - d[p + j]) <= 8);
      const lum = (d: Uint8ClampedArray, p: number) => [0.2126, 0.7152, 0.0722].reduce((sum, k, j) => {
        const v = d[p + j] / 255;
        return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      }, 0);
      const ratios: number[] = [];
      for (let p = 0; p < a.length; p += 4) {
        if (same(b, p) || (c && same(c, p))) continue;
        const x = lum(a, p), y = lum(b, p);
        ratios.push((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05));
      }
      ratios.sort((x, y) => x - y);
      return { changed: ratios.length, contrast: ratios.length ? ratios[ratios.length >> 1] : null };
    }, { focused: src(focused), unfocused: src(unfocused), before: before && src(before), clip });
    s.focus.changedPixels = diff.changed;
    s.focus.changeContrast = diff.contrast === null ? null : Math.floor(diff.contrast * 100) / 100;
    const drawn = s.focus.outline !== 'none' && !/^0px|rgba\(.*, 0\)$/.test(s.focus.outline) && !s.focus.coveredBy;
    s.focus.indicator = diff.changed ? 'visible change' : drawn ? 'stays after blur' : 'none visible';
  } };
  await compare(stops, shots);

  // `text: ...` is what the browser reports for a <summary>, which is named by its text.
  const unnamed = (s: FocusStop) => !!s.aria && !s.aria.includes('"') && !s.aria.startsWith('text: ');
  const esc = (t: string) => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const pct = (v: number, total: number) => (100 * v / total).toFixed(2) + '%';
  const makeSheet = async (file: string, heading: string, note: string, stops: (FocusStop & Partial<TabStop>)[], shots: Shots[]) => {
  const cards = stops.map((s, i) => {
    const { box, focus } = s, shot = shots[i];
    const bad = unnamed(s) || focus.indicator !== 'visible change' || !!focus.coveredBy;
    const notes = [
      `focus: <b>${focus.indicator}</b>${focus.changeContrast ? ` (contrast ${focus.changeContrast}:1)` : ''}`,
      unnamed(s) && '<b>no accessible name</b>', s.jump && `moved ${s.jump}`, focus.coveredBy && `<b>covered by ${esc(focus.coveredBy)}</b>`,
      s.component && esc(s.component),
    ].filter(Boolean).join(' · ');
    return `<div class="c${bad ? ' bad' : ''}"><h2>${s.n}. ${esc(s.aria || s.selector)}</h2><p>${notes}</p>
      <div class="v"><img src="${src(shot.page)}"><i style="left:${pct(box.x - 8, viewport.width)};top:${pct(box.y - 8, viewport.height)};width:${pct(box.width + 16, viewport.width)};height:${pct(box.height + 16, viewport.height)}"></i></div>
      <div class="z">${shot.focused ? `<figure><img src="${src(shot.focused)}"><figcaption>focused</figcaption></figure>` : ''}
      ${shot.unfocused ? `<figure><img src="${src(shot.unfocused)}"><figcaption>not focused</figcaption></figure>` : ''}</div>
      <small>${s.images.page}</small></div>`;
  }).join('');
  await sheet.setContent(`<style>body{font:14px Arial;margin:20px;background:#eee}
    .g{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.c{background:#fff;padding:12px;border:2px solid #ccc;min-width:0}
    .bad{border-color:#c62828}.bad b{color:#c62828}h1{font-size:20px}h2{font-size:16px;margin:0;overflow-wrap:anywhere}p{margin:4px 0 8px}
    .v{position:relative;overflow:hidden;border:1px solid #ccc}.v img{width:100%;display:block}
    .v i{position:absolute;box-sizing:border-box;border:2px dashed #c2185b}
    .z{margin:8px 0;display:flex;gap:8px;background:#f6f6f6;padding:6px}figure{flex:1;margin:0;text-align:center;min-width:0}
    figure img{max-width:100%;max-height:120px}figcaption,small{font-size:12px;color:#555}</style>
    <h1>${esc(heading)}</h1>
    <p>${esc(page.url())}. ${note}The dashed pink box is added here to mark the focused element.</p><div class="g">${cards}</div>`);
  await sheet.screenshot({ path: `${outDir}/${file}`, fullPage: true });
  };
  await makeSheet('contact-sheet.png', `Tab order: ${stops.length} stops. ${end.reason}: ${end.detail}`, '', stops, shots);
  for (const [w, a] of arrowWidgets.entries()) {
    await compare(a.items, itemShots[w]);
    const hidden = a.items.filter(s => s.focus.indicator === 'none visible').length;
    if (hidden) a.problems.push(`${hidden} of ${a.items.length} items have no visible focus indicator`);
    const nameless = a.items.filter(unnamed).length;
    if (nameless) a.problems.push(`${nameless} of ${a.items.length} items have no accessible name`);
    if (!a.items.length) continue;
    a.contactSheet = `${String(a.tabStop).padStart(3, '0')}-arrow-sheet.png`;
    const keys = Object.entries(a.keys).map(([k, v]) => `${k}: ${esc(v)}`).join(' · ');
    await makeSheet(a.contactSheet, `Arrow keys in ${a.role} "${a.name}" (Tab stop ${a.tabStop}): ${a.items.length} items with ${a.key}. ${a.end.reason}: ${a.end.detail}`,
      `${a.problems.length ? `<b style="color:#c62828">${esc(a.problems.join('. '))}.</b> ` : ''}${keys ? `${keys}. ` : ''}`, a.items, itemShots[w]);
  }
  await sheet.close();

  const browser = page.context().browser();
  return {
    schemaVersion: 1,
    url: page.url(), title: await page.title(), capturedAt: new Date().toISOString(),
    browser: browser ? `${browser.browserType().name()} ${browser.version()}` : 'unknown',
    viewport, startedInDialog, end,
    counts: {
      stops: stops.length,
      noVisibleIndicator: stops.filter(s => s.focus.indicator === 'none visible').length,
      staysAfterBlur: stops.filter(s => s.focus.indicator === 'stays after blur').length,
      noName: stops.filter(s => unnamed(s)).length,
      notCompared: stops.filter(s => s.focus.indicator === 'unknown' || s.focus.indicator === 'off screen').length,
      covered: stops.filter(s => s.focus.coveredBy).length,
      jumps: stops.filter(s => s.jump).length,
      arrowProblems: arrowWidgets.reduce((n, a) => n + a.problems.length, 0),
    },
    overview: 'overview.png', contactSheet: 'contact-sheet.png', stops, clickableNotReached, arrowKeyItems, arrowWidgets, arrowSkipped,
  };
}
