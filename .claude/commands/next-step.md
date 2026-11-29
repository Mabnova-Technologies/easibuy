
---
description: Delegate the next (or a given) implementation step to the site-builder subagent
argument-hint: "[optional step number, e.g. 3.2]"
---

Run the next implementation step using the build workflow in CLAUDE.md.

1. Read `PROGRESS.md`. If `$ARGUMENTS` is given, use that step number; otherwise use the first step that isn't ✅.
2. If the previous step is still "awaiting approval", don't start a new one. Remind me what's pending instead.
3. Delegate the step to the **site-builder** subagent with: "Build Step <number> from Implementation-guide.md. Follow your instructions and return your report."
4. When it reports back, review it as described in CLAUDE.md, then show me the report and stop for my approval.