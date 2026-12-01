#!/usr/bin/env node
// Claude Code PostToolUse hook: after Claude edits an Angular template or component, run ESLint on
// that file. Lint errors are written to stderr with exit code 2, which Claude Code shows to Claude
// so it fixes them right away. Exit 0 (silent) for other files or a clean lint.
import { execFileSync } from 'node:child_process';

let input = '';
for await (const chunk of process.stdin) input += chunk;
const file = JSON.parse(input || '{}').tool_input?.file_path ?? '';
if (!/\.(component\.)?html$|\.component\.ts$/.test(file)) process.exit(0);

try {
  execFileSync('npx', ['eslint', '--no-warn-ignored', file], { stdio: 'pipe', encoding: 'utf8' });
} catch (e) {
  if (e.status === 1 && e.stdout) {                 // 1 = lint errors found
    process.stderr.write(`Accessibility/lint errors in ${file} (fix before continuing):\n${e.stdout}`);
    process.exit(2);
  }
  process.stderr.write(`a11y-lint hook could not run ESLint: ${e.message}\n`);   // config problem: don't block
}
process.exit(0);
