#!/usr/bin/env node
// WCAG contrast ratio of two colours, to check a proposed fix before suggesting it.
//   node .claude/skills/a11y-check/scripts/contrast.mjs "#767676" "#ffffff"
//   node .claude/skills/a11y-check/scripts/contrast.mjs "rgb(0, 87, 184)" white --large
// Thresholds (AA): 4.5 normal text, 3 large text (>= 24px, or >= 18.66px bold) and UI components/graphics (1.4.11).
const names = { white: '#ffffff', black: '#000000' };
const parse = (s) => {
  s = names[s.toLowerCase()] ?? s.trim();
  let m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) { let h = m[1]; if (h.length === 3) h = [...h].map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
  m = s.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (m) return m.slice(1, 4).map(Number);
  throw new Error(`Unrecognised colour: ${s} (use #rrggbb, #rgb or rgb(r, g, b); no transparency)`);
};
const lum = (rgb) => { const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const [fg, bg, flag] = process.argv.slice(2);
if (!fg || !bg) { console.error('usage: contrast.mjs <foreground> <background> [--large|--ui]'); process.exit(2); }
const [a, b] = [lum(parse(fg)), lum(parse(bg))];
const ratio = Math.floor(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;   // round down, like axe
const need = flag === '--large' || flag === '--ui' ? 3 : 4.5;
console.log(JSON.stringify({ foreground: fg, background: bg, ratio, required: need, passesAA: ratio >= need }));
