# Accessibility testing for an Angular 20 app (Claude Code + playwright-cli)

Research and setup (December 2026) for accessibility testing of an Angular 20 + Angular CDK app built with Claude Code in VS Code, using playwright-cli (not the Playwright MCP server) and GitHub Actions.

| Document | Covers |
|---|---|
| [accessibility-research-decisions.md](accessibility-research-decisions.md) | The research and decision record: what each source showed, which decision (D1–D11) it drives, and numbered references |
| [accessibility-implementation-todo.md](accessibility-implementation-todo.md) | Step-by-step TODO: what to install, where it comes from, which files to add, and how to check each step worked |
| [keyboard-navigation-testing-tools_2026-12-22_1500.md](keyboard-navigation-testing-tools_2026-12-22_1500.md) | Tools for testing keyboard navigation: what each checks, its limits, and official and GitHub links |
| [research-drafts/](research-drafts/) | Earlier research drafts, superseded by the two docs above |

## Setup files

[setup/](setup/README.md) holds the tested files: the `a11y-check` skill and its scripts, a path-scoped rule, a PostToolUse lint hook, a Playwright axe fixture with a baseline gate, and a GitHub Actions workflow. The folders are named `claude/` and `github/` here; copy them to `.claude/` and `.github/` in the Angular repo (see [setup/README.md](setup/README.md)).

Related: [../angular-miller-columns-text-wrap-virtual-scroll-a11y.md](../angular-miller-columns-text-wrap-virtual-scroll-a11y.md) (wrapping text in virtualized CDK lists).

[../tab-capture/](../tab-capture/README.md) is a script that screenshots every Tab stop on a page. [../keyboard-capture/](../keyboard-capture/README.md) does that and also tests arrow keys, Home and End.
