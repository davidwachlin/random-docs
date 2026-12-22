# Tab capture

A TypeScript script that presses Tab through a web page in Playwright, takes a screenshot at every stop, and reports focus order and focus indicators as images plus JSON.

| File | Purpose |
|---|---|
| `tab-capture-requirements.md` | Requirements, test coverage, known gaps and setup. Start here |
| `tab-capture.ts` | The capture itself |
| `tab-capture.cli.ts` | Runs it on the page open in Playwright CLI |
| `tab-order.spec.ts` | Runs it as a Playwright test. Set the route first |
| `tab-capture.criteria.spec.ts` | The tool's own tests. Run them after changing `tab-capture.ts` |

Status: tested in Chromium on Linux only. Arrow keys aren't supported yet.
