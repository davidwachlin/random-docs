// Runs tab-capture.ts against the page that is open in playwright-cli, and writes report.json.
//   playwright-cli open http://localhost:4200/some-route
//   node tab-capture.cli.ts [output folder] [--max-stops 100] [--session name]     (needs Node 22.18 or later)
// Run it from the folder where you ran `playwright-cli open`.
// To check a dialog, open it first with the keyboard (playwright-cli press Enter): after a mouse
// click, browsers may hide the focus ring on the dialog's first control.
// Exit codes: 0 = report written (read it for problems), 1 = the capture didn't run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { TabReport } from './tab-capture';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'max-stops': { type: 'string', default: '100' }, session: { type: 'string' } },
});
const outDir = positionals[0] ?? 'tab-capture';
const maxStops = Number(values['max-stops']);
const fail = (message: string): never => { console.error(`tab-capture: ${message}`); process.exit(1); };
if (!Number.isInteger(maxStops) || maxStops < 1) fail('--max-stops must be a whole number above 0');
if (values.session && !/^[\w-]+$/.test(values.session)) fail('--session can only contain letters, numbers, _ and -');

const source = readFileSync(new URL('./tab-capture.ts', import.meta.url), 'utf8');
const js = stripTypeScriptTypes(source).replace(/^export /gm, '');
mkdirSync('.playwright-cli', { recursive: true });
const temp = `.playwright-cli/tab-capture-${process.pid}.js`;
writeFileSync(temp, `async page => {\n${js}\nreturn await captureTabStops(page, ${JSON.stringify({ outDir, maxStops })});\n}`);

// Remove images from an earlier run, so a shorter walk doesn't leave old ones behind.
const ours = /^(\d{3,}(-focused|-unfocused)?|overview|contact-sheet)\.png$|^report\.json$/;
if (existsSync(outDir)) for (const f of readdirSync(outDir)) if (ours.test(f)) rmSync(join(outDir, f));

const session = values.session ? `-s=${values.session} ` : '';
const run = spawnSync(`npx playwright-cli ${session}--raw run-code --filename=${temp}`, { shell: true, encoding: 'utf8', maxBuffer: 50e6 });
rmSync(temp);

let report: TabReport | undefined;
try { report = JSON.parse(run.stdout); } catch { /* handled below */ }
if (!report?.stops) fail(`the capture didn't finish.\n${run.stdout}${run.stderr}`);
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ report: join(outDir, 'report.json'), end: report!.end, counts: report!.counts }));
