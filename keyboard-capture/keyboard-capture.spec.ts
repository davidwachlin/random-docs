import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { captureKeyboard } from './keyboard-capture';

test('keyboard focus: Tab and arrow keys', async ({ page }, testInfo) => {
  test.setTimeout(120_000);                            // about half a second per Tab stop
  await page.goto('/some-route');
  // Add steps here to reach the state to check, and wait until the page has finished loading.
  const outDir = testInfo.outputPath('keyboard-capture');
  const report = await captureKeyboard(page, { outDir });   // add arrowKeys: false for Tab only
  writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
  await testInfo.attach('contact sheet', { path: `${outDir}/${report.contactSheet}`, contentType: 'image/png' });
  for (const w of report.arrowWidgets) if (w.contactSheet) {
    await testInfo.attach(`arrow keys: ${w.role} ${w.name}`, { path: `${outDir}/${w.contactSheet}`, contentType: 'image/png' });
  }
  await testInfo.attach('report', { path: `${outDir}/report.json`, contentType: 'application/json' });

  expect(report.stops.length, 'Tab reached at least one control').toBeGreaterThan(0);
  expect(['possible trap', 'max stops'], report.end.detail).not.toContain(report.end.reason);
  expect.soft(report.stops.filter(s => s.focus.indicator === 'none visible').map(s => s.aria), 'controls with no visible focus').toEqual([]);
  expect.soft(report.arrowWidgets.flatMap(w => w.problems.map(p => `${w.role} "${w.name}": ${p}`)), 'arrow key problems').toEqual([]);
});
