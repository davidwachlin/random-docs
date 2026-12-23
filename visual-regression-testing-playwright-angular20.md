# Visual regression testing with Playwright for an Angular 20 app, run by Claude Code

Written 2026-12-22. Checked against Playwright 1.66.1, Angular 20.3 and the current Claude Code docs.

> **Claude: read down to "Appendix" and stop.** The appendix is about 400 lines of files that a command unpacks for you. Do not read or retype it.

## 1. Recommendation

Use Playwright's built-in `toHaveScreenshot()`, commit the baselines, and put one small script between Playwright and Claude.

- **Playwright compares the pixels.** That costs no tokens.
- **A pinned Linux browser in Docker takes every screenshot,** so laptops and CI produce the same image. The Angular app and the tests stay on the host.
- **A script (`visual/vr.mjs`) reports the result.** A pass is one line. A failure is a few lines plus one small before/after crop per distinct change.
- **A Claude Code Stop hook runs the script** when Claude finishes a turn that touched the UI. Claude hears about it only if something changed.
- **Claude fixes unrequested changes itself.** Overwriting a baseline asks for your approval by default.

No hosted service, MCP server or third-party skill is needed. The only additions are `@playwright/test`, `pngjs` and Microsoft's Playwright Docker image.

**Decide first: can the work machine run Docker and pull from `mcr.microsoft.com`?** If not, use local mode (section 6). It needs no Docker, but its baselines can't be shared or used in CI.

## 2. What it costs in tokens

Claude bills an image by size: `ceil(width/28) × ceil(height/28)` tokens, up to 4,784 per image on Claude 4.7 and later models, or 1,568 on others ([vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)). A 1440×900 screenshot is 1,716 tokens at full size.

The test case was one changed button radius in a shared toolbar. It failed 4 of 6 screenshots (two pages, two widths).

| What Claude reads | Text | Images | Total |
|---|---|---|---|
| Playwright's list output, plus expected, actual and diff for each failure | about 2,450 | 16,512 | about 19,000 |
| `npm run vr` output, plus its one crop | about 65 | 36 | about 100 |
| Any passing run through the hook | 0 | 0 | 0 |

Image figures come from the formula. Text is estimated at four characters per token. Neither includes the normal cost of a Claude turn.

The saving comes from three things the script does:

1. **It crops to the change** and puts before and after in one image.
2. **It groups identical changes.** The button changed in four screenshots and was reported once, with "same change in 3 more". A header change across 40 pages at one width also becomes one image.
3. **It hides everything else:** progress output, stack traces and server logs.

Other ways to keep the cost down:

- **Skip the subagent for normal use.** The Mainmatter article suggests one to keep the main context clean. With output this small, a subagent's own startup context costs more than it saves. Consider one with `model: haiku` only for a large redesign with many distinct changes.
- **Prefer the CLI to an MCP server.** Anthropic's [cost guide](https://code.claude.com/docs/en/costs) recommends CLI tools as more context-efficient.
- **Keep the instructions in a skill, not CLAUDE.md.** A skill's body loads only when it is used.

## 3. How it works

```
Claude edits the UI, then finishes its turn
  Stop hook -> visual/vr.mjs
     no UI change, or already checked  -> exit, silent
     ng build                          -> compile error? report it and stop
     Playwright on the host <-> pinned browser in Docker
     all match                         -> exit, silent
     differences                       -> Claude gets the summary and crop paths
        not requested -> Claude fixes the code
        requested     -> Claude asks to update those baselines
```

**Why only the browser is in Docker.** The [Mainmatter article](https://mainmatter.com/blog/2026/11/03/local-visual-regression-testing/) runs the whole test project in a container: a custom Dockerfile, a mounted project, a separate `node_modules` volume and a version check. Playwright can also [connect to a browser server in a container](https://playwright.dev/docs/docker), with `exposeNetwork` letting that browser reach the host's localhost. This removes the Dockerfile and the second dependency install. The script takes the image version from the installed Playwright package, so the two can't drift apart.

The article's main lessons are kept: pin the environment, give people and agents one command, and treat updating a baseline as destructive.

## 4. Set it up

Needs an Angular 20 app using npm, Git, Docker, and Node 22 or 24. From the Angular project root, with `DOC` set to this file's path:

```bash
npm i -D @playwright/test@1.66.1 pngjs

# unpack the appendix; existing files are never overwritten
DOC=path/to/this-document.md
node -e 'const fs=require("fs"),p=require("path");for(const m of fs.readFileSync(process.argv[1],"utf8").replace(/\r/g,"").matchAll(/^<!-- file: (\S+) -->\n+````\w*\n([\s\S]*?)\n````$/gm)){if(fs.existsSync(m[1])){console.log("EXISTS, merge by hand:",m[1]);continue}fs.mkdirSync(p.dirname(m[1]),{recursive:true});fs.writeFileSync(m[1],m[2]+"\n");console.log("wrote",m[1])}' "$DOC"

npm pkg set "scripts.vr=node visual/vr.mjs" "scripts.vr:new=node visual/vr.mjs new" "scripts.vr:update=node visual/vr.mjs update"
printf '\nvisual/.out/\nvisual/baselines/local-*/\n' >> .gitignore
docker pull --platform linux/amd64 mcr.microsoft.com/playwright:v1.66.1-noble
```

Run these in a Bash shell (Git Bash on Windows). If `.claude/settings.json` already exists, merge the `permissions` and `hooks` blocks by hand.

Then adapt it to the app:

1. **`visual/pages.visual.ts`**: replace the sample tests with real routes.
2. **`visual/data/`**: add one JSON file per API response. `/api/clients` reads `clients.json`; `/api/a/b` reads `a_b.json`. Change the `**/api/**` pattern in `fixtures.ts` if the API lives elsewhere. Files are matched on path only, so the HTTP method and query string are ignored.
3. **Sign-in**: if routes sit behind a login, mock the auth calls the same way or load a saved Playwright `storageState`. This depends on the app and isn't covered by the sample.
4. **Baselines**: on a clean, known-good branch, run `npm run vr:new`, **look at the PNGs yourself once**, run `npm run vr` a few times to confirm it's stable, then commit.

### Prompt for the work machine

```
Set up visual regression testing using <this document>. Read it only down to
"Appendix". Unpack the files with the command in section 4; don't retype them.
Then replace the sample tests with these screens: <5-10 routes>. Build the
visual/data files from our existing mocks or API types, using made-up data.
Run npm run vr:new, then npm run vr three times. Stop and show me the list of
baseline files before committing.
```

## 5. Everyday use

| Command | What it does |
|---|---|
| `npm run vr` | Check everything |
| `npm run vr -- --grep "clients"` | Check matching tests |
| `npm run vr:new` | Add missing baselines; never changes existing ones |
| `npm run vr:update -- --grep "clients"` | Rewrite changed baselines for matching tests |
| `npm run vr:update -- --all` | Rewrite every changed baseline, for a deliberate redesign |

Sample failure, exactly as Claude sees it:

```
VR FAIL 4/6: 1 distinct diffs, 0 without baseline, 0 distinct errors
1. clients @w1440 254px at x125 y12 114x40 -> visual/.out/diff-1.png (top=before bottom=after, ~36 tokens)
   same change in 3 more: clients @w1024, settings @w1440, settings @w1024
```

**How much to automate.** `vr:update` sits under `ask` in `.claude/settings.json`, so Claude proposes and you approve. To remove that prompt, move it to `allow`. The changed PNGs still show in the pull request, but nothing then stops Claude from approving its own mistake before review. I'd keep `ask`.

**The hook runs once per turn.** If Claude is already continuing because of the hook, it stays silent, so it can't loop. After a fix, the skill has Claude re-run the affected tests itself.

**CI.** `.github/workflows/visual.yml` runs the same command on pull requests and uploads the report on failure. It uses no Claude tokens. Skip that file if the team uses another CI system; the step is just `npm ci && npm run vr`.

**Branches.** Baselines are committed, so each release branch carries its own. After a merge conflict in a PNG, take either side and regenerate it.

## 6. No Docker: local mode

Set `VR_BROWSER=local` to use a browser on the machine. Its baselines go in a separate, git-ignored folder, because rendering varies by operating system, browser and hardware ([Playwright docs](https://playwright.dev/docs/test-snapshots)).

```bash
npx playwright install chromium
export VR_BROWSER=local      # PowerShell: $env:VR_BROWSER="local"
npm run vr:new               # on the base branch, before changing anything
# make the change, then:
npm run vr
```

This answers "did my change alter anything else?" on one machine. When the base branch moves, delete `visual/baselines/local-*` and capture again. Set the variable where Claude Code starts, so the hook sees it too.

## 7. Settings that matter

### Colour threshold: use 0, not the default

Playwright's `threshold` (default 0.2) is how different a pixel's colour may be before it counts. The default missed real colour changes in the test app's toolbar:

| Background change | 0.2 (default) | 0.1 | 0.05 | 0.02 | 0 |
|---|---|---|---|---|---|
| `#e8eaf6` → `#e3f2fd` (lavender to light blue) | missed | missed | missed | caught | caught |
| `#e8eaf6` → `#dfe1ed` (slightly darker) | missed | missed | missed | caught | not run |
| `#e8eaf6` → `#eceef8` (barely lighter) | missed | missed | missed | missed | caught |

A wrong design token is exactly this kind of change. With a pinned browser the threshold can be 0: eight consecutive runs of all six screenshots passed. If identical code ever fails on a real machine, find the cause first, and don't go above 0.02.

### Don't allow a percentage of changed pixels

A common setting is `maxDiffPixelRatio: 0.01`. On a 1440×900 page that permits 12,960 changed pixels. The button change above was 254, so it would have passed.

### Angular 20, Material and CDK

- **Virtual scroll:** `fullPage` doesn't expand a scrolling container inside the page. Screenshot the visible part, set `scrollTop` to a multiple of `itemSize`, and wait for a row you expect there.
- **Long text:** put long names in the mock data, or truncation and wrapping never get tested.
- **Animations:** Playwright stops CSS animations and hides the text cursor by default. The config also asks for reduced motion.
- **Fonts and icons:** serve them from the app, for example with [Fontsource](https://fontsource.org) packages. A font from a CDN can fail or change behind a company proxy.
- **Dates:** the fixture fixes the clock, time zone and locale.
- **Dialogs, menus and tooltips:** these render in an overlay outside the component, so screenshot the page or the overlay, not the host element.
- **Always a fresh build:** the script runs `ng build` each time. A reused `ng serve` may still be serving the old version, which would be a false pass. It uses the development configuration, so production-only CSS optimisation isn't covered.
- **Support status:** Angular lists [version 20 as unsupported](https://angular.dev/reference/versions). An upgrade is a good use for these baselines: capture before, compare after.

### What to cover first

Start with 5–10 screens at two widths. Add the states people break: empty, error, long text, open dialog. Prefer one element over a whole page when only that element matters. Each extra screenshot is another baseline to keep right.

`--only-changed` doesn't help here. It selects tests by changed test files and their imports, and these tests don't import the Angular code. Use `--grep`.

## 8. Alternatives considered

| Option | Verdict |
|---|---|
| **[maxrihter/claude-skill-visual-regression](https://github.com/maxrihter/claude-skill-visual-regression)** | Not recommended. It had 1 star when checked, shows a Playwright 1.50.1 image, and its example allows 1% changed pixels. |
| **Playwright MCP** | Fine for exploring a page. Poor as a regression check: Claude has to look every time, so passes cost tokens too. |
| **Playwright Test Agents** (`npx playwright init-agents`) | They plan, write and repair functional tests. A different job. |
| **TestDino MCP** | Reads CI results from a hosted service. Unnecessary when the script already summarises failures. |
| **Argos, Chromatic, Percy** | Worth it if designers need to approve changes in a web page. Argos's own [October 2026 comparison](https://argos-ci.com/blog/percy-vs-chromatic-vs-argos) puts entry plans at $100, $179 and $199 a month. Screenshots leave the company, so expect a security review. |
| **Lost Pixel** | Don't adopt. It is being [shut down](https://argos-ci.com/blog/lost-pixel-alternatives). |

The Mainmatter article estimates that AI-driven pull requests raised one project's screenshot volume by 2.5–3 times, which is the main cost argument against hosted tools.

## 9. What was tested, and what wasn't

**Tested** on a small Angular 20.3 app with Material and CDK virtual scroll: missing baselines, repeat runs, a shared style change, a layout change, colour changes, a compile error, an unmocked API call, targeted and full updates, local mode, and the hook script fed the documented input. A full run took 5–8 seconds for six screenshots.

**Not tested:**

- **The real Docker image.** Docker wasn't available. The same browser server ran in an isolated network with no direct route to the app, and passed. The first real run should confirm the container starts, especially behind a company proxy.
- **The tests ran on Chromium 159, not the build shipped with Playwright 1.66.1.** Capture baselines with the real image.
- **The hook inside a live Claude Code session,** and the CI workflow.
- **Apple Silicon and Windows.** The image is pinned to `linux/amd64` to match typical CI. On Apple Silicon it is emulated and slower. `VR_PLATFORM=linux/arm64` is faster, but may not match amd64 baselines.

**Known limits:**

- Committed PNGs stay in Git history. The six test baselines totalled about 120 KB. With hundreds, consider Git LFS or external storage.
- A Playwright upgrade changes the browser. Upgrade in its own pull request and regenerate baselines there.
- The container keeps running between checks to save time. Stop it with `docker stop vr-browser-1.66.1`. It listens only on this machine, on port 3111 (`VR_PORT` changes that). The app uses port 4310.
- Screenshots go into Git, so mock data must be made up, never real customer data.

## Sources

- Mainmatter, [Local visual regression testing](https://mainmatter.com/blog/2026/11/03/local-visual-regression-testing/)
- Playwright: [visual comparisons](https://playwright.dev/docs/test-snapshots), [assertion options](https://playwright.dev/docs/api/class-pageassertions), [Docker](https://playwright.dev/docs/docker), [CLI](https://playwright.dev/docs/test-cli), [connection options](https://playwright.dev/docs/api/class-testoptions), [release notes](https://playwright.dev/docs/release-notes)
- Claude Code: [hooks](https://code.claude.com/docs/en/hooks), [skills](https://code.claude.com/docs/en/skills), [permissions](https://code.claude.com/docs/en/permissions), [subagents](https://code.claude.com/docs/en/sub-agents), [costs](https://code.claude.com/docs/en/costs)
- Claude API: [vision and image tokens](https://platform.claude.com/docs/en/build-with-claude/vision)
- Angular: [version compatibility](https://angular.dev/reference/versions)

---

# Appendix: files

Unpack these with the command in section 4.

<!-- file: playwright.visual.config.ts -->

````ts
import { defineConfig } from '@playwright/test';

const local = process.env.VR_BROWSER === 'local';
const ws = process.env.VR_WS;

export default defineConfig({
  testDir: './visual',
  testMatch: '**/*.visual.ts',
  outputDir: './visual/.out/results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [
    ['json', { outputFile: 'visual/.out/report.json' }],
    ['html', { outputFolder: 'visual/.out/html', open: 'never' }],
  ],
  // One baseline set for the pinned Linux browser; a separate, untracked set for local browsers.
  snapshotPathTemplate: `visual/baselines/${local ? 'local-{platform}' : 'linux'}/{testFileName}/{arg}-{projectName}{ext}`,
  expect: {
    toHaveScreenshot: { threshold: 0, stylePath: './visual/screenshot.css' },
  },
  use: {
    baseURL: 'http://localhost:4310',
    locale: 'en-US',
    timezoneId: 'America/New_York',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    ...(ws ? { connectOptions: { wsEndpoint: ws, exposeNetwork: '<loopback>' } } : {}),
  },
  projects: [
    { name: 'w1440', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } } },
    { name: 'w1024', use: { browserName: 'chromium', viewport: { width: 1024, height: 768 } } },
  ],
  webServer: {
    command: 'node visual/serve.mjs', // serves the build that visual/vr.mjs has just made
    url: 'http://localhost:4310',
    reuseExistingServer: false,
  },
});
````

<!-- file: visual/vr.mjs -->

````js
#!/usr/bin/env node
// check: node visual/vr.mjs [playwright args]
// new:   node visual/vr.mjs new [playwright args]             add missing baselines only
// update: node visual/vr.mjs update --grep "name" | --all     rewrite changed baselines
// hook:  node visual/vr.mjs hook                              Claude Code Stop hook
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT);
const OUT = 'visual/.out';
const PORT = process.env.VR_PORT ?? '3111';
const MAX_GROUPS = 5, PAD = 24, MAX_SIDE = 640;
// What the hook treats as "could change the UI". Adjust to the repo.
const UI_PATHS = ['src', 'public', 'angular.json', 'package.json'];

const modes = ['new', 'update', 'hook'];
const [mode, args] = modes.includes(process.argv[2])
  ? [process.argv[2], process.argv.slice(3)] : ['check', process.argv.slice(2)];
const say = mode === 'hook' ? console.error : console.log; // the hook reports on stderr
const finish = code => process.exit(mode === 'hook' && code ? 2 : code);
const sh = (cmd, a) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 28 });

function fingerprint() {
  const h = createHash('sha1');
  h.update(sh('git', ['rev-parse', 'HEAD:./']).stdout ?? '');
  h.update(sh('git', ['diff', 'HEAD', '--', ...UI_PATHS]).stdout ?? '');
  const fresh = sh('git', ['ls-files', '-o', '--exclude-standard', '--', ...UI_PATHS]).stdout ?? '';
  for (const f of fresh.split('\n').filter(Boolean)) h.update(f).update(readFileSync(f));
  return h.digest('hex');
}

// Docker opens the port before the server inside is ready, so wait for an HTTP answer.
const isReady = () => fetch(`http://127.0.0.1:${PORT}/`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);

async function startBrowser() {
  if (process.env.VR_WS || process.env.VR_BROWSER === 'local') return;
  const req = createRequire(join(ROOT, 'package.json'));
  const viaTest = createRequire(req.resolve('@playwright/test/package.json'));
  const viaPw = createRequire(viaTest.resolve('playwright/package.json'));
  const core = dirname(viaPw.resolve('playwright-core/package.json'));
  const { version } = JSON.parse(readFileSync(join(core, 'package.json'), 'utf8'));
  const name = `vr-browser-${version}`;
  const ps = sh('docker', ['ps', '-q', '-f', `name=^${name}$`]);
  if (ps.status !== 0) failEnv(`Docker is not available: ${tail(ps.stderr || String(ps.error))}`);
  if (!ps.stdout.trim()) {
    const r = sh('docker', ['run', '-d', '--rm', '--init', '--ipc=host', '--name', name,
      '--platform', process.env.VR_PLATFORM ?? 'linux/amd64',
      '-p', `127.0.0.1:${PORT}:3000`, '-v', `${core}:/pw:ro`,
      `mcr.microsoft.com/playwright:v${version}-noble`,
      'node', '/pw/cli.js', 'run-server', '--port', '3000', '--host', '0.0.0.0']);
    if (r.status !== 0) failEnv(`could not start the browser container: ${tail(r.stderr || String(r.error))}`);
  }
  process.env.VR_WS = `ws://127.0.0.1:${PORT}/`;
  for (let i = 0; !(await isReady()); i++) {
    if (i === 60) failEnv(`the browser container did not answer on port ${PORT}: ${tail(sh('docker', ['logs', name]).stderr)}`);
    await new Promise(r => setTimeout(r, 500));
  }
}

const strip = s => (s ?? '').replace(/\x1b\[[0-9;]*m/g, '');
const tail = s => strip(s).trim().split('\n').slice(-6).join('\n').slice(0, 800);
function fail(msg) { say(`VR ERROR (not a visual diff): ${msg}`); finish(3); }
// Environment trouble must not send Claude back to work, so the hook exits 1 (non-blocking) here.
function failEnv(msg) { say(`VR ERROR (environment): ${msg}`); process.exit(mode === 'hook' ? 1 : 3); }

function collect(suite, list = []) {
  for (const s of suite.suites ?? []) collect(s, list);
  for (const spec of suite.specs ?? []) for (const t of spec.tests) list.push({ title: spec.title, ...t });
  return list;
}

// Bounding box of Playwright's red diff pixels.
function diffBox(png) {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < png.height; y++) for (let x = 0; x < png.width; x++, i += 4)
    if (png.data[i] === 255 && !png.data[i + 1] && !png.data[i + 2]) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  return x1 < 0 ? { x: 0, y: 0, w: png.width, h: png.height } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function crop(png, b) {
  const out = new PNG({ width: b.w, height: b.h, fill: true });
  const w = Math.min(b.w, png.width - b.x), h = Math.min(b.h, png.height - b.y);
  if (w > 0 && h > 0) PNG.bitblt(png, out, b.x, b.y, w, h, 0, 0);
  return out;
}
function shrink(png) {
  const k = Math.ceil(Math.max(png.width, png.height) / MAX_SIDE);
  if (k <= 1) return png;
  const out = new PNG({ width: Math.floor(png.width / k), height: Math.floor(png.height / k) });
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) for (let c = 0; c < 4; c++) {
    let sum = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) sum += png.data[((y * k + j) * png.width + x * k + i) * 4 + c];
    out.data[(y * out.width + x) * 4 + c] = sum / (k * k);
  }
  return out;
}
// Before and after in one image: stacked when wide, side by side when tall.
function pair(a, b) {
  const gap = 8, stack = a.width > a.height;
  const out = new PNG(stack ? { width: a.width, height: a.height * 2 + gap } : { width: a.width * 2 + gap, height: a.height });
  for (let i = 0; i < out.data.length; i += 4) out.data.set([255, 0, 255, 255], i);
  PNG.bitblt(a, out, 0, 0, a.width, a.height, 0, 0);
  PNG.bitblt(b, out, 0, 0, b.width, b.height, stack ? 0 : a.width + gap, stack ? a.height + gap : 0);
  return { png: out, layout: stack ? 'top=before bottom=after' : 'left=before right=after' };
}

function report(tests) {
  const bad = tests.filter(t => t.status === 'unexpected');
  const groups = new Map(), missing = [], errors = new Map();
  for (const t of bad) {
    const r = t.results.at(-1), id = `${t.title} @${t.projectName}`;
    const msg = strip(r.errors?.map(e => e.message).join('\n') ?? r.error?.message);
    const file = kind => r.attachments.find(a => a.name.endsWith(`-${kind}.png`))?.path;
    if (/snapshot doesn't exist/.test(msg)) { missing.push(id); continue; }
    if (!file('diff') || !file('expected')) {
      const text = msg.match(/No file in visual\/data for: .*/)?.[0] ?? msg.trim().split('\n').slice(0, 4).join(' ').slice(0, 300);
      errors.set(text, [...(errors.get(text) ?? []), id]);
      continue;
    }
    const [before, after, diff] = ['expected', 'actual', 'diff'].map(k => PNG.sync.read(readFileSync(file(k))));
    const box = diffBox(diff);
    const key = createHash('sha1').update(crop(before, box).data).update(crop(after, box).data).digest('hex');
    const size = before.width !== after.width || before.height !== after.height
      ? ` size ${before.width}x${before.height}->${after.width}x${after.height}` : '';
    const px = msg.match(/(\d+) pixels/)?.[1] ?? '?';
    if (groups.has(key)) groups.get(key).same.push(id);
    else groups.set(key, { id, box, px, size, before, after, same: [] });
  }
  if (!bad.length) { say(`VR OK ${tests.length} passed`); return 0; }
  say(`VR FAIL ${bad.length}/${tests.length}: ${groups.size} distinct diffs, ${missing.length} without baseline, ${errors.size} distinct errors`);
  let n = 0;
  for (const g of groups.values()) {
    if (++n > MAX_GROUPS) { say(`...${groups.size - MAX_GROUPS} more distinct diffs; fix these first`); break; }
    const { box } = g, x = Math.max(0, box.x - PAD), y = Math.max(0, box.y - PAD);
    const W = Math.max(g.before.width, g.after.width), H = Math.max(g.before.height, g.after.height);
    const area = { x, y, w: Math.min(W, box.x + box.w + PAD) - x, h: Math.min(H, box.y + box.h + PAD) - y };
    const { png, layout } = pair(shrink(crop(g.before, area)), shrink(crop(g.after, area)));
    const path = `${OUT}/diff-${n}.png`;
    writeFileSync(path, PNG.sync.write(png));
    const tokens = Math.ceil(png.width / 28) * Math.ceil(png.height / 28);
    say(`${n}. ${g.id} ${g.px}px at x${box.x} y${box.y} ${box.w}x${box.h}${g.size} -> ${path} (${layout}, ~${tokens} tokens)`);
    if (g.same.length) say(`   same change in ${g.same.length} more: ${g.same.slice(0, 4).join(', ')}${g.same.length > 4 ? ', ...' : ''}`);
  }
  if (missing.length) say(`no baseline: ${missing.slice(0, 8).join(', ')} -> npm run vr:new`);
  for (const [text, ids] of [...errors].slice(0, 3)) say(`error in ${ids.length} (${ids[0]}): ${text}`);
  return 1;
}

const okFile = `${OUT}/last-ok`;
let print;
if (mode === 'hook') {
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch {}
  if (input.stop_hook_active) process.exit(0); // one round per turn, never a loop
  if (!(sh('git', ['status', '--porcelain', '--', ...UI_PATHS]).stdout ?? '').trim()) process.exit(0);
}
print = fingerprint();
if (mode === 'hook' && existsSync(okFile) && readFileSync(okFile, 'utf8') === print) process.exit(0);
if (mode === 'update' && !args.length) fail('update needs --grep "test name", or --all to rewrite every changed baseline');

mkdirSync(OUT, { recursive: true });
rmSync(`${OUT}/report.json`, { force: true });
await startBrowser();
const snapshots = { check: 'none', hook: 'none', new: 'missing', update: 'changed' }[mode];
const cli = join(dirname(createRequire(join(ROOT, 'package.json')).resolve('@playwright/test/package.json')), 'cli.js');
const ng = join(ROOT, 'node_modules/@angular/cli/bin/ng.js');
const build = sh(process.execPath, [ng, 'build', '--configuration', 'development', '--output-path', `${OUT}/app`, '--progress=false']);
if (build.status !== 0) {
  const text = strip(build.stderr + build.stdout);
  fail(`ng build failed\n${text.slice(Math.max(0, text.search(/\[ERROR\]/))).trim().slice(0, 800)}`);
}
const run = sh(process.execPath, [cli, 'test', '-c', 'playwright.visual.config.ts',
  `--update-snapshots=${snapshots}`, ...args.filter(a => a !== '--all')]);
if (!existsSync(`${OUT}/report.json`)) fail(tail(run.stderr || run.stdout));
const json = JSON.parse(readFileSync(`${OUT}/report.json`, 'utf8'));
const tests = collect(json);
if (!tests.length) fail(tail(json.errors?.map(e => e.message).join('\n')) || 'no tests matched');
const code = report(tests);
if (code === 0 && !args.length) writeFileSync(okFile, print);
if (code === 0 && (mode === 'new' || mode === 'update')) {
  const files = (sh('git', ['status', '--porcelain', '-uall', '--', 'visual/baselines']).stdout ?? '').trimEnd();
  if (process.env.VR_BROWSER !== 'local') say(files ? `baselines changed:\n${files.split('\n').slice(0, 20).join('\n')}` : 'no baseline files changed');
}
finish(code);
````

<!-- file: visual/serve.mjs -->

````js
// Static server for the built Angular app, with fallback to index.html for routes.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const root = join(process.cwd(), 'visual/.out/app/browser');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\]|\.\.)+/, '');
  const file = extname(path) ? path : 'index.html';
  try {
    const body = await readFile(join(root, file));
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(4310, '127.0.0.1');
````

<!-- file: visual/fixtures.ts -->

````ts
import { test as base, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const test = base.extend<{ stable: void }>({
  stable: [
    async ({ page }, use) => {
      const unmocked: string[] = [];
      await page.clock.setFixedTime(new Date('2026-01-15T15:00:00Z'));
      // GET /api/clients -> visual/data/clients.json
      await page.route('**/api/**', async route => {
        const name = new URL(route.request().url()).pathname.replace(/^.*\/api\//, '').replaceAll('/', '_');
        const file = join(process.cwd(), 'visual/data', `${name}.json`);
        if (existsSync(file)) return route.fulfill({ path: file, contentType: 'application/json' });
        unmocked.push(`${name}.json`);
        return route.abort();
      });
      await use();
      if (unmocked.length) throw new Error(`No file in visual/data for: ${[...new Set(unmocked)].join(', ')}`);
    },
    { auto: true },
  ],
});
export { expect };
````

<!-- file: visual/pages.visual.ts -->

````ts
import { test, expect } from './fixtures';

test('clients', async ({ page }) => {
  await page.goto('/clients');
  await expect(page.getByText('Client 001')).toBeVisible();
  await expect(page).toHaveScreenshot('clients.png');
});

test('clients scrolled', async ({ page }) => {
  await page.goto('/clients');
  const list = page.getByTestId('client-list');
  await expect(list.getByText('Client 001')).toBeVisible();
  await list.evaluate(el => (el.scrollTop = 4000)); // a multiple of itemSize
  await expect(list.getByText('Client 101')).toBeVisible();
  await expect(list).toHaveScreenshot('clients-scrolled.png');
});

test('settings', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(page).toHaveScreenshot('settings.png');
});
````

<!-- file: visual/screenshot.css -->

````css
/* Applied only while a screenshot is taken. */
[data-vr-hide] { visibility: hidden !important; }
````

<!-- file: .claude/skills/visual-regression/SKILL.md -->

````md
---
name: visual-regression
description: Check, add or update Playwright screenshot baselines for the Angular app. Use after a change that can alter how the UI looks, when a "VR FAIL" message appears, or when asked for visual regression tests.
allowed-tools: Bash(npm run vr) Bash(npm run vr -- *) Bash(npm run vr:new) Bash(npm run vr:new -- *)
---
Use only these commands. Do not call Playwright directly or open its report, traces or full screenshots.

- `npm run vr` checks everything. `npm run vr -- --grep "clients"` checks matching tests.
- `npm run vr:new` adds baselines for new tests and never changes existing ones.
- `npm run vr:update -- --grep "clients"` rewrites changed baselines for matching tests.

On `VR OK`: stop. Do not look at any image.

On `VR FAIL`:
1. Read the listed `visual/.out/diff-N.png` files, once each. Each shows before and after, cropped to the change. "same change in N more" needs no further look.
2. Compare each change with what was asked for. Only the requested property should differ: not size, position, colour or spacing nearby.
3. Not requested: fix the code and run the affected tests again with `--grep`.
4. Requested: run `vr:update` for those tests only and name them in your summary.
5. Unsure: leave the baseline alone and ask.

Never raise `threshold`, add `maxDiffPixels`, hide an element or delete a test to get a pass.

On `VR ERROR`: it is a build or environment problem, not a visual change. Fix that first.

Adding a test: copy the pattern in `visual/pages.visual.ts`, import `test` from `./fixtures`, wait for real content before the screenshot, and put API responses in `visual/data/` (`/api/a/b` reads `a_b.json`).
````

<!-- file: .claude/settings.json -->

````json
{
  "permissions": {
    "allow": ["Bash(npm run vr *)", "Bash(npm run vr:new *)"],
    "ask": ["Bash(npm run vr:update *)"]
  },
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["${CLAUDE_PROJECT_DIR}/visual/vr.mjs", "hook"],
            "timeout": 300
          }
        ]
      }
    ]
  }
}
````

<!-- file: .github/workflows/visual.yml -->

````yaml
name: visual
on: pull_request
permissions:
  contents: read
jobs:
  visual:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - run: npm run vr
      - if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: visual-report
          path: |
            visual/.out/html
            visual/.out/diff-*.png
````

