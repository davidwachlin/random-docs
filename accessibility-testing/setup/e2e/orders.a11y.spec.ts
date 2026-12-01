import { test, expect } from './axe.fixture';

test.describe('orders accessibility @a11y', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();   // app rendered before scanning
  });

  test('orders page has no new violations', async ({ expectNoNewA11yViolations }) => {
    await expectNoNewA11yViolations('orders-page');
  });

  test('archive dialog has no new violations', async ({ page, makeAxeBuilder, expectNoNewA11yViolations }) => {
    await page.getByRole('button', { name: 'Archive orders' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // CDK overlays render in .cdk-overlay-container at the end of <body>, outside the component.
    await expectNoNewA11yViolations('archive-dialog', makeAxeBuilder().include('.cdk-overlay-container'));
  });
});
