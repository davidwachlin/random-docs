// axe-core scan of the current playwright-cli page. Run from the repo root:
//   npx playwright-cli --raw run-code --filename=.claude/skills/a11y-check/scripts/axe-scan.js
// Output: one JSON object. Every violation node carries a CSS selector, the nearest Angular
// component host (custom element) to find the source template, and axe's own data
// (e.g. measured contrast ratios), so findings can be quoted as evidence, not guessed.
async page => {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });   // path is relative to the repo root
  return await page.evaluate(async () => {
    const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
    const r = await axe.run(document, {
      runOnly: { type: 'tag', values: TAGS },
      rules: { 'target-size': { enabled: true } },          // WCAG 2.2 2.5.8; off by default in axe
    });
    const host = sel => {
      let el = document.querySelector(sel);
      while (el && !(el.tagName.includes('-') && el.tagName !== 'CDK-VIRTUAL-SCROLL-VIEWPORT')) el = el.parentElement;
      return el ? el.tagName.toLowerCase() : null;
    };
    const node = n => {
      const sel = n.target.join(' ');
      const o = { selector: sel, component: host(n.target[n.target.length - 1]), html: n.html.slice(0, 120) };
      const d = (n.any[0] || n.all[0] || n.none[0] || {}).data;
      if (d && d.contrastRatio !== undefined) o.contrast = { fg: d.fgColor, bg: d.bgColor, ratio: d.contrastRatio, required: Number(String(d.expectedContrastRatio).replace(':1', '')) };
      if (n.failureSummary) o.why = n.failureSummary.split('\n').slice(1, 3).map(s => s.trim()).join(' ');
      return o;
    };
    const group = list => list.map(v => ({ rule: v.id, impact: v.impact, wcag: v.tags.filter(t => /^wcag\d{3,}$/.test(t)), help: v.help, count: v.nodes.length, nodes: v.nodes.slice(0, 8).map(node) }));
    return {
      url: location.href, axe: axe.version, tags: TAGS,
      violations: group(r.violations),
      needsReview: group(r.incomplete).map(({ rule, help, count, nodes }) => ({ rule, help, count, nodes: nodes.slice(0, 3) })),
      passed: r.passes.length,
    };
  });
}
