# Accessibility setup files (tested December 1, 2026)

Copy into the Angular repo root. The folders here are named `claude/` and `github/`; in the repo they must be `.claude/` and `.github/`.

```bash
REPO=/path/to/angular-repo
cp -R claude/. "$REPO/.claude/"           # skill, rule, hook (merge settings.json by hand if one exists)
cp -R github/. "$REPO/.github/"           # workflows/a11y.yml
mkdir -p "$REPO/e2e" && cp e2e/* "$REPO/e2e/"
# playwright.config.example.ts: merge its webServer/reporter settings into the repo's playwright.config.ts
cd "$REPO" && mkdir -p .claude/skills/a11y-check/references && \
  curl -sfL https://raw.githubusercontent.com/github/awesome-copilot/main/instructions/a11y.instructions.md \
  -o .claude/skills/a11y-check/references/a11y-patterns.md
npm i -D @playwright/cli axe-core @playwright/test @axe-core/playwright
```

Full steps and checks: [../accessibility-implementation-todo.md](../accessibility-implementation-todo.md).
