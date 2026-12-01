// WCAG 1.4.12 Text Spacing: applies the success criterion's spacing values, then lists elements
// whose text is now clipped (content larger than the box, and the box hides overflow).
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/text-spacing.js
// Reload the page afterwards to remove the injected style.
async page => {
  const before = await page.evaluate(() => document.querySelectorAll('*').length);
  await page.addStyleTag({ content: `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
                                     p { margin-bottom: 2em !important; }` });
  await page.waitForTimeout(100);   // let layout settle after the style change
  return await page.evaluate((before) => {
    const clips = v => ['hidden', 'clip'].includes(v);
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!el.textContent.trim() || el.closest('cdk-virtual-scroll-viewport')) continue;   // virtual lists scroll by design
      const cs = getComputedStyle(el);
      const clipsX = clips(cs.overflowX) && el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis';
      const clipsY = clips(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
      if (!clipsX && !clipsY) continue;
      let h = el.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
      out.push({ selector: el.tagName.toLowerCase() + (el.classList.length ? '.' + [...el.classList].filter(c => !c.startsWith('ng-') && !c.startsWith('cdk-')).join('.') : ''),
                 component: h?.tagName.toLowerCase() ?? null, clipped: clipsY ? 'vertical' : 'horizontal',
                 box: { w: el.clientWidth, h: el.clientHeight }, content: { w: el.scrollWidth, h: el.scrollHeight },
                 text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 70) });
    }
    return { criterion: '1.4.12', applied: 'line-height 1.5, letter 0.12em, word 0.16em, paragraph 2em', clipped: out.slice(0, 25), elementsChecked: before };
  }, before);
}
