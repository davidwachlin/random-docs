import { test as base, expect, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type AxeFixtures = {
  /** New AxeBuilder with the team's tags. Call .include()/.exclude() as needed, then .analyze(). */
  makeAxeBuilder: () => AxeBuilder;
  /** Scan, attach full results to the HTML report, and fail only on violations not in the baseline file. */
  expectNoNewA11yViolations: (name: string, builder?: AxeBuilder) => Promise<void>;
};

export const test = base.extend<AxeFixtures>({
  makeAxeBuilder: async ({ page }, use) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });       // no mid-animation colours
    await use(() => new AxeBuilder({ page }).withTags(WCAG_TAGS).options({ rules: { 'target-size': { enabled: true } } }));
  },
  expectNoNewA11yViolations: async ({ makeAxeBuilder }, use, testInfo) => {
    await use(async (name, builder) => {
      const results = await (builder ?? makeAxeBuilder()).analyze();
      await testInfo.attach(`axe-${name}.json`, { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
      // Fingerprint = rule + target selector. Stable across runs, unlike full HTML snippets.
      const found = results.violations.flatMap(v => v.nodes.map(n => `${v.id} | ${n.target.join(' ')}`)).sort();
      const file = path.join(__dirname, 'a11y-baseline', `${name}.json`);
      const known: string[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
      if (process.env.A11Y_UPDATE_BASELINE) {                   // A11Y_UPDATE_BASELINE=1 npx playwright test ... to accept the current state
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(found, null, 2) + '\n');
        return;
      }
      const added = found.filter(f => !known.includes(f));
      const fixed = known.filter(k => !found.includes(k));
      if (fixed.length) testInfo.annotations.push({ type: 'a11y-fixed', description: `${fixed.length} baseline item(s) no longer found; remove them from ${path.basename(file)}: ${fixed.join('; ')}` });
      expect(added, `New accessibility violations (rule | selector). Full results are attached as axe-${name}.json.`).toEqual([]);
    });
  },
});
export { expect };
