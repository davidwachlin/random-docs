// WCAG 1.4.10 Reflow: sets the viewport to 320 CSS px wide (equal to 1280px at 400% zoom),
// reports horizontal scrolling and the elements wider than the viewport, then restores the size.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/reflow.js
// Data tables, maps and diagrams are allowed to scroll in two directions: judge those by hand.
async page => {
  const original = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(200);
  const result = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.right > vw + 1 && !el.closest('[style*="overflow"]') && getComputedStyle(el.parentElement).overflowX === 'visible';
    });
    const outer = wide.filter(el => !wide.some(o => o !== el && o.contains(el)));   // outermost offenders only
    const list = outer.slice(0, 15).map(el => {
        let h = el.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
        return { selector: el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].filter(c => !c.startsWith('ng-') && !c.startsWith('cdk-')).join('.') : ''),
                 component: h?.tagName.toLowerCase() ?? null, width: Math.round(el.getBoundingClientRect().width),
                 isTable: el.tagName === 'TABLE' || !!el.closest('table') };
      });
    return { criterion: '1.4.10', viewport: vw, pageScrollsHorizontally: document.documentElement.scrollWidth > vw, scrollWidth: document.documentElement.scrollWidth, widerThanViewport: list };
  });
  if (original) await page.setViewportSize(original);
  return result;
}
