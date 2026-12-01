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
