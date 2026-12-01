// Checks every cdk-virtual-scroll-viewport: container role/name, and whether rendered items expose
// their position in the full list (aria-setsize / aria-posinset), which screen readers need because
// only visible rows exist in the DOM. Also checks the viewport can be reached by keyboard.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/virtual-scroll.js
async page => page.evaluate(() => [...document.querySelectorAll('cdk-virtual-scroll-viewport')].map(vp => {
  let h = vp.parentElement; while (h && !h.tagName.includes('-')) h = h.parentElement;
  const items = [...vp.querySelectorAll('[role="option"],[role="row"],[role="treeitem"],[role="listitem"],li')];
  const first = items[0];
  return {
    component: h?.tagName.toLowerCase() ?? null,
    containerRole: vp.getAttribute('role'), containerName: vp.getAttribute('aria-label') || vp.getAttribute('aria-labelledby'),
    // Chrome makes scrollable containers focusable (scrolling only). Moving between items needs a roving
    // tabindex (one item with tabindex=0) or aria-activedescendant on the focused container.
    itemKeyboardModel: vp.getAttribute('aria-activedescendant') ? 'aria-activedescendant' : vp.querySelector('[tabindex="0"]') ? 'roving tabindex' : 'none',
    renderedItems: items.length,
    itemRole: first?.getAttribute('role') ?? null,
    hasSetsize: items.length > 0 && items.every(i => i.hasAttribute('aria-setsize')),
    hasPosinset: items.length > 0 && items.every(i => i.hasAttribute('aria-posinset')),
    sample: first ? { setsize: first.getAttribute('aria-setsize'), posinset: first.getAttribute('aria-posinset') } : null,
  };
}))
