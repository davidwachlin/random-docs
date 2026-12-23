// Runs keyboard-capture.ts against the page that is open in playwright-cli, and writes report.json.
//   playwright-cli open http://localhost:4200/some-route
//   node keyboard-capture.cli.mts [output folder] [options]          (needs Node 22.18 or later)
//     --max-stops 100   stop after this many Tab stops
//     --tab-only        don't press the arrow keys, Home and End inside lists, trees, tabs, menus and so on.
//                       Those keys can change the page: many widgets select an item as soon as it gets focus.
//     --max-items 20    stop after this many items in each widget
//     --settle-ms 50    wait at least this long after each key press. Raise it above the app's loading time if
//                       moving to an item loads more data, or the next key press may come too early
//     --session name    use a named playwright-cli session
// Run it from the folder where you ran `playwright-cli open`.
// To check a dialog, open it first with the keyboard (playwright-cli press Enter): after a mouse
// click, browsers may hide the focus ring on the dialog's first control.
// Exit codes: 0 = report written (read it for problems), 1 = the capture didn't run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { KeyboardReport } from './keyboard-capture';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'max-stops': { type: 'string', default: '100' }, 'tab-only': { type: 'boolean', default: false }, 'max-items': { type: 'string', default: '20' }, 'settle-ms': { type: 'string', default: '50' }, session: { type: 'string' } },
});
const outDir = positionals[0] ?? 'keyboard-capture';
const maxStops = Number(values['max-stops']), maxItems = Number(values['max-items']), settleMs = Number(values['settle-ms']);
const fail = (message: string): never => { console.error(`keyboard-capture: ${message}`); process.exit(1); };
if (!Number.isInteger(maxStops) || maxStops < 1) fail('--max-stops must be a whole number above 0');
if (!Number.isInteger(maxItems) || maxItems < 1) fail('--max-items must be a whole number above 0');
if (!Number.isInteger(settleMs) || settleMs < 0) fail('--settle-ms must be a whole number');
if (values.session && !/^[\w-]+$/.test(values.session)) fail('--session can only contain letters, numbers, _ and -');

const source = readFileSync(new URL('./keyboard-capture.ts', import.meta.url), 'utf8');
const js = stripTypeScriptTypes(source).replace(/^export /gm, '');
mkdirSync('.playwright-cli', { recursive: true });
const temp = `.playwright-cli/keyboard-capture-${process.pid}.js`;
writeFileSync(temp, `async page => {\n${js}\nreturn await captureKeyboard(page, ${JSON.stringify({ outDir, maxStops, maxItems, settleMs, arrowKeys: !values['tab-only'] })});\n}`);

// Remove images from an earlier run, so a shorter walk doesn't leave old ones behind.
const ours = /^(\d{3,}(-arrow-(sheet|\d{2,}))?(-focused|-unfocused)?|overview|contact-sheet)\.png$|^report\.json$/;
if (existsSync(outDir)) for (const f of readdirSync(outDir)) if (ours.test(f)) rmSync(join(outDir, f));

const session = values.session ? `-s=${values.session} ` : '';
const run = spawnSync(`npx playwright-cli ${session}--raw run-code --filename=${temp}`, { shell: true, encoding: 'utf8', maxBuffer: 50e6 });
rmSync(temp);

let report: KeyboardReport | undefined;
try { report = JSON.parse(run.stdout); } catch { /* handled below */ }
if (!report?.stops) fail(`the capture didn't finish.\n${run.stdout}${run.stderr}`);
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ report: join(outDir, 'report.json'), end: report!.end, counts: report!.counts,
  ...(!values['tab-only'] ? { arrows: report!.arrowWidgets.map(w => ({ widget: `${w.role} "${w.name}"`, items: w.items.length, end: w.end.reason, problems: w.problems })) } : {}) }));
