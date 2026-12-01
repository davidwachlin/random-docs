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
