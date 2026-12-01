// Keyboard walk: presses Tab from the top of the page and records every focus stop.
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/focus-walk.js
// Evidence for WCAG 2.1.1 Keyboard, 2.4.3 Focus Order, 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured.
// Also lists elements that look clickable (cursor:pointer) but are not keyboard-focusable.
// It records facts; a person or the agent judges them against the design.
async page => {
  const MAX_STOPS = 60;
  // If a modal dialog is open, walk inside it (cycling there is correct modal behaviour).
  // Otherwise start from the top of the document without clicking anything.
  const scope = await page.evaluate(() => {
    const dlg = [...document.querySelectorAll('[role="dialog"],[role="alertdialog"],dialog[open]')].pop();
    if (dlg) { const t = dlg.querySelector('[tabindex="0"].cdk-focus-trap-anchor') || dlg; t.focus(); return 'dialog'; }
    document.activeElement?.blur(); window.scrollTo(0, 0);
    const start = document.createElement('span'); start.tabIndex = -1; start.id = '__walk_start';
    document.body.prepend(start); start.focus(); start.remove(); return 'page';
  });
  const stops = [];
  for (let i = 0; i < MAX_STOPS; i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const sel = (e) => { if (e.id) return '#' + e.id; const c = [...e.classList].filter(x => !x.startsWith('ng-') && !x.startsWith('cdk-')).slice(0, 2); return e.tagName.toLowerCase() + (c.length ? '.' + c.join('.') : ''); };
      let h = el.parentElement; while (h && !(h.tagName.includes('-') && h.tagName !== 'CDK-VIRTUAL-SCROLL-VIEWPORT')) h = h.parentElement;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      const indicator = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = document.elementFromPoint(cx, cy);
      const obscured = r.width > 0 && top !== null && top !== el && !el.contains(top);
      const lb = el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent;
      const [nameFrom, raw] = el.getAttribute('aria-label') ? ['aria-label', el.getAttribute('aria-label')] : lb ? ['aria-labelledby', lb]
        : el.labels?.length ? ['label', el.labels[0].textContent] : (el.textContent || '').trim() ? ['content', el.textContent]
        : el.getAttribute('placeholder') ? ['placeholder only', el.getAttribute('placeholder')] : el.getAttribute('title') ? ['title only', el.getAttribute('title')] : ['none', ''];
      const name = (raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      return { selector: sel(el), component: h?.tagName.toLowerCase() ?? null, role: el.getAttribute('role') || el.tagName.toLowerCase(), name, nameFrom,
               focusIndicator: indicator, obscuredBy: obscured ? sel(top) : null, inViewport: r.bottom > 0 && r.top < innerHeight };
    });
    if (!s) break;                                           // focus left the page content
    const prev = stops.findIndex(p => p.selector === s.selector && p.name === s.name);
    if (prev === 0) { if (scope === 'dialog') stops.push({ note: 'focus cycles inside the dialog (expected for a modal)' }); break; }
    if (prev > 0) { stops.push({ ...s, note: scope === 'page' ? 'possible focus trap: focus returned to an earlier stop' : 'focus cycles inside the dialog' }); break; }
    stops.push(s);
  }
  const mouseOnly = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => {
    const cs = getComputedStyle(e); if (cs.cursor !== 'pointer' || cs.visibility === 'hidden') return false;
    if (e.closest('a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])')) return false;
    return !e.parentElement || getComputedStyle(e.parentElement).cursor !== 'pointer';   // report the outermost one only
  }).slice(0, 20).map(e => ({ tag: e.tagName.toLowerCase(), cls: [...e.classList].filter(x => !x.startsWith('ng-')).join('.'), text: e.textContent.trim().slice(0, 50) })));
  return { scope, stops: stops.map((s, i) => ({ n: i + 1, ...s })),
           noFocusIndicator: stops.filter(s => s.selector && !s.focusIndicator).map(s => s.selector),
           obscured: stops.filter(s => s.obscuredBy).map(s => `${s.selector} under ${s.obscuredBy}`),
           weakNames: stops.filter(s => ['placeholder only', 'title only', 'none'].includes(s.nameFrom)).map(s => `${s.selector} (${s.nameFrom}: "${s.name}")`),
           mouseOnlyClickables: mouseOnly };
}
