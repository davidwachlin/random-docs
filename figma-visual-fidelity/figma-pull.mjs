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
