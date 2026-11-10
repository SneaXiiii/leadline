<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Leadline project rules

- The task list is `docs/tasks.md` and the design is `docs/build-plan.md`. Work tasks in order, and only pick a task whose **Needs** are all `Done`.
- A task is done only when the test in its **Test** column is in the repo and passing. Update its **Status** and the Progress table in the same change.
- Outside services (sheets, email, calls, time) go through `src/providers/` via `createProviders()`, never called directly. Use the fakes in tests.
- Feature code lives in its module folder under `src/modules/`.
- Before finishing: `npm run lint`, `npm run typecheck`, `npm run format:check`, `npm test`.
