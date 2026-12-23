# Visual regression testing for an Angular 20 app: existing tools compared

Written 2026-12-22. This replaces an earlier document on the same topic that described a custom script. **Nothing here needs custom tooling.**

Goal: Claude Code runs the checks with as little human help and as few tokens as possible.

## 1. Recommendation

**Use Playwright's own screenshot comparison. Add no visual-testing service or MCP server.**

| Part | Use | Why |
|---|---|---|
| Comparing screens | Playwright `toHaveScreenshot()` | Free and built in. The comparison uses no tokens. |
| Same result on every machine | Microsoft's Playwright Docker image | Rendering differs between operating systems. |
| Short output for Claude | Playwright's `failures` reporter, with `-x` | A pass prints one line. |
| Small images for Claude | Screenshot elements, not whole pages | Cuts image tokens by about 90% in the example below. |
| Guidance for Claude | Optional: the `playwright-visual-testing` skill from `mosherozen/opencode` | Smallest of the skills reviewed, with sound rules. Its tolerance setting needs changing. |
| Debugging a page | Playwright CLI and its official skill | Microsoft recommends it over its MCP server for coding agents. |

**When to choose something else:** if designers or testers must approve changes in a web page, look at a hosted service (section 5). Argos has the lowest published price of the four compared.

**Check first:** can the work machine run Docker and pull from `mcr.microsoft.com`? If not, baselines only work on the machine that made them.

## 2. Token cost

An image costs `ceil(width/28) × ceil(height/28)` tokens, up to a cap that depends on the model ([Claude vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)).

One changed button radius was tested on a small Angular 20 app with a shared toolbar:

| Approach | Text | Images | Total |
|---|---|---|---|
| Passing run, `failures` reporter | about 5 | 0 | **about 5** |
| One toolbar screenshot (1440×64) fails; Claude reads all 3 images | about 750 | 468 | **about 1,200** |
| Four page screenshots fail, run with `-x`; Claude reads 1 diff image | about 650 | 1,716 | **about 2,400** |
| Same four failures, default reporter; Claude reads all 12 images | about 2,450 | 16,512 | **about 19,000** |

Image counts come from the formula. Text is estimated at four characters per token. A normal Claude turn costs extra.

**What saves the most, in order:**

1. **Screenshot the element, not the page.** The toolbar image is 156 tokens; a full 1440×900 page is 1,716.
2. **Stop at the first failure (`-x`).** One shared style change can fail dozens of tests for the same reason.
3. **Tell Claude to open the diff image first,** and the other two only if the diff isn't clear.
4. **Use the `failures` reporter** (Playwright 1.65 or later). It mainly shortens passing runs. A failure prints about as much as with other reporters.
5. **Don't have Claude look at pages that passed.**

## 3. Playwright's built-in features

### What it does

`toHaveScreenshot()` waits until two captures in a row match, then compares the result with a saved baseline. On failure it writes expected, actual and diff images. It stops CSS animations and hides the text cursor by default ([docs](https://playwright.dev/docs/api/class-pageassertions)).

| Command or option | Use |
|---|---|
| `npx playwright test -x` | Check, stopping at the first failure |
| `npx playwright test --last-failed` | Re-run only what failed |
| `npx playwright test --update-snapshots=missing` | Add new baselines; leaves existing ones alone |
| `npx playwright test toolbar --update-snapshots` | Rewrite changed baselines in matching test files |
| `npx playwright show-report` | Side-by-side view for a person |
| `mask`, `stylePath` | Hide content that can't be made stable |

`--only-changed` won't help much. It follows changes to test files and their imports, not Angular source.

### Install

```bash
npm i -D @playwright/test@1.66.1

docker run -d --rm --init --ipc=host --name pw -p 127.0.0.1:3000:3000 \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  npx -y playwright@1.66.1 run-server --port 3000 --host 0.0.0.0
```

The image version must match the installed Playwright version. The container needs access to an npm registry. On Apple Silicon, add `--platform linux/amd64` if CI runs on amd64; it will be slower.

This is ordinary Playwright configuration. The tests and app run on the host, and only the browser runs in Docker:

```ts
// playwright.visual.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e/visual',
  reporter: [['failures'], ['html', { open: 'never', onlyFailures: true }]],
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}{ext}',
  expect: { toHaveScreenshot: { threshold: 0 } },
  use: {
    baseURL: 'http://localhost:4200',
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    timezoneId: 'America/New_York',
    reducedMotion: 'reduce',
    connectOptions: { wsEndpoint: 'ws://127.0.0.1:3000/', exposeNetwork: '<loopback>' },
  },
  webServer: { command: 'npx ng serve', url: 'http://localhost:4200', reuseExistingServer: false },
});
```

```ts
// e2e/visual/toolbar.spec.ts
import { test, expect } from '@playwright/test';

test('toolbar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-01-15T15:00:00Z'));
  await page.route('**/api/clients', route => route.fulfill({ json: [{ name: 'Client 001' }] }));
  await page.goto('/clients');
  await expect(page.getByText('Client 001')).toBeVisible();
  await expect(page.locator('mat-toolbar')).toHaveScreenshot('toolbar.png');
});
```

Run it with `npx playwright test -c playwright.visual.config.ts`. **To test at more than one width,** add Playwright projects and put `{projectName}` in `snapshotPathTemplate`; otherwise they overwrite each other's baselines.

**The alternative** is to run the whole test project inside the container, as the [Mainmatter article](https://mainmatter.com/blog/2026/11/03/local-visual-regression-testing/) does with Docker Compose. That needs a Dockerfile and a second dependency install, but it isolates everything.

**Without Docker,** remove `connectOptions` and run `npx playwright install chromium`. Then don't share the baselines or use them in CI.

### Settings to get right

**The default colour tolerance is too loose.** `threshold` defaults to 0.2. In the test app's toolbar:

| Background change | 0.2 (default) | 0.05 | 0.02 | 0 |
|---|---|---|---|---|
| `#e8eaf6` → `#e3f2fd` (lavender to light blue) | missed | missed | caught | caught |
| `#e8eaf6` → `#eceef8` (barely lighter) | missed | missed | missed | caught |

With one fixed browser, 0 was stable over eight repeat runs. If unchanged code fails, look for the cause before raising it.

**Avoid `maxDiffPixelRatio: 0.01`.** Many guides suggest it, and it appears in all four skills below. On a 1440×900 page it allows 12,960 changed pixels. The button change was 254.

### Angular 20, Material and CDK

- **Virtual scroll:** `fullPage` won't expand a list that scrolls inside the page. Screenshot the visible part. For other positions, set `scrollTop` to a multiple of `itemSize` and wait for an expected row.
- **Long text:** put long names in the mock data so truncation and wrapping are covered.
- **Dialogs, menus and tooltips:** they render in an overlay outside the component. Screenshot the overlay or page.
- **Fonts and icons:** serve them from the app. A CDN font can fail or change behind a company proxy.
- **Compile errors:** run `npx ng build` first. In testing, a compile error under `ng serve` showed up only as a server timeout.
- **Old builds:** keep `reuseExistingServer: false`. A running dev server may still be serving the previous version.
- **Support:** Angular now lists [version 20 as unsupported](https://angular.dev/reference/versions). Check version ranges before adding Angular-specific tools.

## 4. Claude skills, CLI, MCP and agents

### Visual-testing skills

Each skill was read at its source. None is from Microsoft or Anthropic.

| Skill | Size of main file | Good | Watch out for |
|---|---|---|---|
| **[mosherozen/opencode](https://github.com/mosherozen/opencode)**, `playwright-visual-testing` | 3 KB, plus 16 KB loaded only when needed | Prefers element screenshots. Says never to accept baselines without review. MIT. Last commit August 2026. | Example config allows 1% changed pixels and retries. Docker example uses 1.48.2. Part of one person's config repo. |
| **[petrkindlmann/qa-skills](https://github.com/petrkindlmann/qa-skills)**, `visual-testing` | 18 KB | Most complete. Covers hosted tools too, and has its own evaluation tests. MIT. Last commit November 2026. | About six times larger. Example allows 0.5% changed pixels. |
| **[testdino-hq/playwright-skill](https://github.com/testdino-hq/playwright-skill)**, `core/visual-regression.md` | 39 KB for the visual guide | Broad Playwright coverage, including an Angular guide. MIT. Last commit December 2026. | About 9,700 tokens to load the visual guide. Suggests 1%. |
| **[maxrihter/claude-skill-visual-regression](https://github.com/maxrihter/claude-skill-visual-regression)** | 14 KB | Clear steps. Asks before updating baselines. MIT. | Stops to ask about every failure, so it can't run unattended. Pins Playwright 1.50.1. Commits baselines itself. Allows 1%. Last commit July 2026. |

**Best fit: `mosherozen`**, with two overrides in the project's CLAUDE.md:

```
Visual tests: keep threshold at 0. Never add maxDiffPixels or maxDiffPixelRatio.
On failure open only the *-diff.png first. Fix changes that weren't asked for.
Ask before running --update-snapshots on existing baselines.
```

Install into the project:

```bash
npx skills add mosherozen/opencode --skill playwright-visual-testing -a claude-code
```

`skills` is Vercel's open-source installer. Skills run with Claude's permissions, so read the files first; this one had no scripts, only instructions. **A skill is optional.** Those four CLAUDE.md lines plus Playwright cover most of the need.

### Playwright CLI, MCP and Test Agents

| Tool | For visual regression | Unattended? | Tokens |
|---|---|---|---|
| **[Playwright CLI](https://github.com/microsoft/playwright-cli)** | Doesn't compare with baselines. Good for finding why a page looks wrong. | Yes | Microsoft calls it more token-efficient than MCP for coding agents. Its skill is 18 KB. |
| **[Playwright MCP](https://github.com/microsoft/playwright-mcp)** | Takes screenshots but doesn't compare with baselines, so Claude must judge by eye each time. | Yes | Higher: tool definitions and page snapshots enter the context. |
| **[Playwright Test Agents](https://playwright.dev/docs/test-agents)** | Plan, write and repair functional tests. Their docs don't mention visual testing. | Yes | Runs a browser through MCP. |

**Don't use the "healer" agent on visual tests.** Its instructions let it mark a test to be skipped (`test.fixme()`) when it believes the test is right but it keeps failing. For a visual test, that could hide a real regression.

```bash
npm i -g @playwright/cli@latest && playwright-cli install --skills=claude   # CLI
npx playwright init-agents --loop=claude                                    # Test Agents
```

### Letting Claude work unattended

Claude Code's own [permission rules](https://code.claude.com/docs/en/permissions) are enough. In `.claude/settings.json`:

```json
{
  "permissions": {
    "allow": ["Bash(npx playwright test *)"],
    "ask": ["Bash(npx playwright test *-u*)"]
  }
}
```

"Ask" rules win over "allow", so Claude checks and fixes freely but needs approval for any command with `-u` or `--update-snapshots`. A test name containing `-u` also prompts, which is harmless. These rules match command text and aren't a security barrier, so review changed images in the pull request too.

## 5. Other tools

### Open source

| Tool | Latest release | Verdict |
|---|---|---|
| **[BackstopJS](https://github.com/garris/BackstopJS)** 6.3.25 | October 2026 | Good if there are no Playwright tests: screens are listed in a JSON file, with Docker (`--docker`) and `backstop approve` built in. A second framework otherwise. |
| **[reg-cli](https://www.npmjs.com/package/reg-cli)** 0.19.0 | December 2026 | Compares two folders of images and writes HTML or JSON reports. Useful only if something else takes the screenshots. |
| **[reg-suit](https://www.npmjs.com/package/reg-suit)** 0.14.5 | August 2025 | Older release; not reviewed further. |
| **[odiff](https://www.npmjs.com/package/odiff-bin)** 4.5.1 | December 2026 | Fast image comparison with a Playwright add-on. Consider only if comparison time becomes a problem. |
| **Storybook** | Version 11.1, December 2026 | Version 11 needs Angular 21 or later. Angular 20 needs version 10 or earlier. A lot of setup just for screenshots. |
| **Lost Pixel** | November 2024 | Avoid. It is [being shut down](https://argos-ci.com/blog/lost-pixel-alternatives). |

### Hosted services

These store screenshots off site and give people a page to approve changes. Expect a security review.

| Service | Free | Paid | How Claude connects |
|---|---|---|---|
| **[Argos](https://argos-ci.com/pricing)** | 5,000 screenshots a month, one person | From $100/month for 35,000, then $0.003 each. SAML sign-on is $200/month extra. | [MCP server, CLI and skills](https://argos-ci.com/docs/agents/agents) on every plan. The CLI can list only the changes needing review, and can approve or reject. |
| **[Percy](https://www.browserstack.com/pricing?product=percy)** | 5,000 a month | $199/month billed yearly for 10,000, then $0.036 each. Includes an AI review agent. | BrowserStack's MCP server |
| **[Chromatic](https://www.chromatic.com/pricing)** * | 5,000 a month, Chrome only | $179/month for 35,000; $399 for 85,000; then $0.008 each | Its own MCP server, in beta. Built mainly around Storybook, but takes Playwright tests. |
| **[Applitools](https://applitools.com/platform-pricing/)** | Trial only | $667/month billed yearly for 1,000 page checks | Its own MCP server, included |

\* Chromatic's own page couldn't be opened. Its figures come from several third-party pages dated September to November 2026; confirm before relying on them.

Usage adds up quickly: 20 screens at 2 widths, run 10 times a day for 22 working days, is 8,800 screenshots a month. That is over every free allowance above.

**TestDino** ([MCP package](https://www.npmjs.com/package/testdino-mcp)) isn't a comparison tool. It stores Playwright results in its hosted dashboard and lets Claude query failures and their screenshots. It's only worth considering for a large CI suite. Its [visual testing article](https://testdino.com/blog/playwright-mcp-visual-testing) doesn't give setup, pricing or token figures.

## 6. Suggested order

1. Confirm Docker works and set up Playwright as in section 3.
2. Write 5–10 element screenshots for the parts that break most, using made-up data only. Baselines go into Git.
3. Create baselines, **look at them once yourself**, run the tests three times to confirm they're stable, then commit.
4. Add the permission rules and the CLAUDE.md lines.
5. Use it for two weeks. Add the skill only if Claude writes poor tests.
6. Consider a hosted service only if reviewing images in pull requests becomes a problem.

### Prompt for Claude Code

```
Read <this document>, sections 1 and 3 and "Letting Claude work unattended".
Set up Playwright visual tests as described, using only Playwright's own
features. Don't write helper scripts. Start with these screens: <list>.
Use made-up API data. Create baselines with --update-snapshots=missing, run
the tests three times, then stop and list the baseline files for my review.
```

## 7. How this was checked

- **Run on a small Angular 20.3 app** (Material, CDK virtual scroll): the config and sample test above, reporter output sizes, the colour table and the three install commands in section 4.
- **Read at the source:** the four skills, the Playwright CLI and MCP readmes, the generated Test Agent files, and the Argos, Percy and Applitools pricing pages.
- **Not tested:** the Docker container itself (the same browser server was run without Docker), the permission rules in a live session, BackstopJS, and every hosted service. The tests used Chromium 159, not the version shipped with Playwright 1.66.1.
- **Token use of MCP servers and hosted tools wasn't measured.** Those comparisons rest on the vendors' own statements.

## Sources

- [Mainmatter: local visual regression testing](https://mainmatter.com/blog/2026/11/03/local-visual-regression-testing/)
- Playwright: [visual comparisons](https://playwright.dev/docs/test-snapshots), [reporters](https://playwright.dev/docs/test-reporters), [command line](https://playwright.dev/docs/test-cli), [Docker](https://playwright.dev/docs/docker), [release notes](https://playwright.dev/docs/release-notes)
- Claude: [image tokens](https://platform.claude.com/docs/en/build-with-claude/vision), [reducing cost](https://code.claude.com/docs/en/costs), [permissions](https://code.claude.com/docs/en/permissions)
- Argos: [how agents review changes](https://argos-ci.com/blog/ai-visual-testing), [comparison with Percy](https://argos-ci.com/compare/percy)
- Chromatic figures: [usagepricing.com](https://www.usagepricing.com/blueprint/chromatic), [productbuilderstack.com](https://productbuilderstack.com/tools/chromatic/)
