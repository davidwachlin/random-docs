// Presses Tab through the current page state and records every focus stop.
// Use it from a Playwright test (tab-order.spec.ts) or with playwright-cli (tab-capture.cli.ts).
// This file must stay self-contained (type-only imports) so playwright-cli can run it.
import type { Frame, Page } from '@playwright/test';

export interface TabCaptureOptions {
  /** Folder for the images. */
  outDir?: string;
  /** Stop after this many Tab stops. */
  maxStops?: number;
  /** Wait after each key press so focus transitions finish. */
  settleMs?: number;
  /** Pixels around the element in close-ups. */
  padding?: number;
}

/** 'stays after blur': an outline is drawn, but it also remains when focus moves away, so check it by eye. */
export type Indicator = 'visible change' | 'none visible' | 'stays after blur' | 'off screen' | 'unknown';

export interface TabStop {
  n: number;
  /** File names, relative to the folder that holds report.json. */
  images: { page: string; focused: string | null; unfocused: string | null };
  /** Role, name and states as the browser exposes them, e.g. `button "Save"`. Inside an iframe, this describes the control in it. */
  aria: string;
  selector: string;
  /** Nearest component host, skipping Angular CDK and Material elements. */
  component: string | null;
  tag: string;
  tabindex: string | null;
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
  /** Set when focus moved up, or left on the same row. Worth a look, not always wrong. */
  jump: 'up' | 'left' | null;
}

export interface TabReport {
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
  counts: { stops: number; noVisibleIndicator: number; staysAfterBlur: number; notCompared: number; noName: number; covered: number; jumps: number };
  overview: string;
  contactSheet: string;
  stops: TabStop[];
  /** Elements with a pointer cursor that Tab never reached. */
  clickableNotReached: { selector: string; text: string }[];
  /** Options, menu items, tabs and so on that share a widget with a Tab stop. Test their arrow keys separately. */
  arrowKeyItems: number;
}

export async function captureTabStops(page: Page, options: TabCaptureOptions = {}): Promise<TabReport> {
  const { outDir = 'tab-capture', maxStops = 60, settleMs = 50, padding = 24 } = options;
  type Win = Window & { __tab?: {
    stops: Element[]; sel: (e: Element) => string; panels: (e: Element) => Element[]; up: (e: Element) => Element | null; scrolls: [Element, number, number][][]; dialog: Element | null;
  } };
  type Raw = Omit<TabStop, 'n' | 'images' | 'aria' | 'jump'> & { seen: number; last: number; multi: boolean };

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
    const dialog = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')]
      .filter(d => d.getClientRects().length > 0)
      // Only modal dialogs, or ones the user is in. A cookie banner is just part of the page.
      .filter(d => d.matches(':modal') || d.getAttribute('aria-modal') === 'true' || d.contains(document.activeElement)).pop() ?? null;
    (window as Win).__tab = { stops: [], sel, panels, up, scrolls: [], dialog };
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
    const around = t.panels(el).map((e): [Element, number, number] => [e, e.scrollLeft, e.scrollTop]);
    if (seen === -1 || (multi && seen === last)) { t.stops.push(el); t.scrolls.push(around); }
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    const covered = top && !el.contains(top) && !top.contains(el) && !top.shadowRoot && !(top instanceof HTMLLabelElement);
    let host: Element | null = el;
    while (host && !/^(?!CDK-|MAT-).+-/.test(host.tagName)) host = t.up(host);
    return {
      seen, last, multi,
      selector: t.sel(el), component: host?.tagName.toLowerCase() ?? null,
      tag: el.tagName.toLowerCase(), tabindex: el.getAttribute('tabindex'),
      focus: {
        indicator: 'unknown' as const, changedPixels: null, changeContrast: null,
        outline: cs.outlineStyle === 'none' ? 'none' : `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`,
        boxShadow: cs.boxShadow, coveredBy: covered ? t.sel(top) : null,
      },
      box: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
      scroll: { x: Math.round(around.reduce((n, a) => n + a[1], 0)), y: Math.round(around.reduce((n, a) => n + a[2], 0)) },
    };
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
  const clipFor = ({ box }: Pick<TabStop, 'box'>) => {
    const x = Math.max(0, box.x - padding), y = Math.max(0, box.y - padding);
    const width = Math.min(viewport.width, box.x + box.width + padding) - x;
    const height = Math.min(viewport.height, box.y + box.height + padding) - y;
    return width > 1 && height > 1 ? { x, y, width, height } : null;
  };

  // 1. Walk
  const stops: TabStop[] = [];
  const shots: { page: Buffer; focused: Buffer | null; unfocused: Buffer | null }[] = [];
  let end: TabReport['end'] = { reason: 'max stops', detail: `stopped at the ${maxStops}-stop limit` };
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
    shots.push({
      page: await shoot(`${outDir}/${id}.png`),
      focused: clip && await shoot(`${outDir}/${id}-focused.png`, clip),
      unfocused: null,
    });
    stops.push({
      n, images: { page: `${id}.png`, focused: clip && `${id}-focused.png`, unfocused: null },
      aria: aria.split('\n')[0].replace(/^- /, '').replace(/^'(.*)':?.*$/, (_, t: string) => t.replace(/''/g, "'")).replace(/ \[active\]/, '').replace(/^(\w+ "(?:[^"\\]|\\.)*"[^:]*):.*$/, '$1').replace(/:$/, '').slice(0, 200), ...stop, jump,
    });
  }

  // 2. The same close-up without focus
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (const [i, s] of stops.entries()) {
    const clip = clipFor(s);
    if (!clip) { s.focus.indicator = 'off screen'; continue; }
    const now = await page.evaluate(i => {
      const t = (window as Win).__tab!;
      for (const [e, left, top] of t.scrolls[i]) e.scrollTo({ left, top, behavior: 'instant' });
      // The element may move or hide without focus (a skip link does), and that's a visible change.
      // It can't be compared if it's gone or its panel no longer scrolls to the same place.
      return t.stops[i].isConnected && t.scrolls[i].every(([e, left, top]) => Math.abs(e.scrollLeft - left) <= 1 && Math.abs(e.scrollTop - top) <= 1);
    }, i);
    if (!now) continue;
    await settle();
    s.images.unfocused = s.images.page.replace('.png', '-unfocused.png');
    shots[i].unfocused = await shoot(`${outDir}/${s.images.unfocused}`, clip);
  }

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
  await page.evaluate(() => { document.getElementById('__tabOverlay')?.remove(); delete (window as Win).__tab; });

  // 4. Compare close-ups and build the contact sheet in a temporary tab
  const src = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 1500, height: 900 });
  for (const [i, s] of stops.entries()) {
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
  }

  // `text: ...` is what the browser reports for a <summary>, which is named by its text.
  const unnamed = (s: TabStop) => !!s.aria && !s.aria.includes('"') && !s.aria.startsWith('text: ');
  const esc = (t: string) => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const pct = (v: number, total: number) => (100 * v / total).toFixed(2) + '%';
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
    <h1>Tab order: ${stops.length} stops. ${esc(end.reason)}: ${esc(end.detail)}</h1>
    <p>${esc(page.url())}. The dashed pink box is added here to mark the focused element.</p><div class="g">${cards}</div>`);
  await sheet.screenshot({ path: `${outDir}/contact-sheet.png`, fullPage: true });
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
    },
    overview: 'overview.png', contactSheet: 'contact-sheet.png', stops, clickableNotReached, arrowKeyItems,
  };
}
