import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { captureTabStops } from './tab-capture';

test('tab order and focus indicators', async ({ page }, testInfo) => {
  test.setTimeout(120_000);                            // about half a second per Tab stop
  await page.goto('/some-route');
  // Add steps here to reach the state to check, and wait until the page has finished loading.
  const outDir = testInfo.outputPath('tab-capture');
  const report = await captureTabStops(page, { outDir });
  writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
  await testInfo.attach('contact sheet', { path: `${outDir}/${report.contactSheet}`, contentType: 'image/png' });
  await testInfo.attach('report', { path: `${outDir}/report.json`, contentType: 'application/json' });

  expect(report.stops.length, 'Tab reached at least one control').toBeGreaterThan(0);
  expect(['possible trap', 'max stops'], report.end.detail).not.toContain(report.end.reason);
  expect.soft(report.stops.filter(s => s.focus.indicator === 'none visible').map(s => s.aria), 'controls with no visible focus').toEqual([]);
});
