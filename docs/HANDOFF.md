# Orbit engineering handoff · Codex to Claude Code

**Phase 2 · 2026-12-29** — Ready for independent testing with disposable data. Keep personal vaults disconnected pending that review.

## Start here

Use the local workspace. At handoff, Git tracks only the README and three screenshots from the earlier documentation push. The Phase 1 app and Phase 2 source remain local and untracked. Do not use `git clean` or rely on a fresh GitHub clone to recover this work. No push, deployment or new dependency was part of Phase 2.

Use Node.js 24. From the directory containing `package.json` run

```sh
npm ci
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
```

For a new isolated disk demo, first ensure there is no `ORBIT_VAULT_PATH` setting in the shell or Next.js environment files. Then use

```sh
trial="$(mktemp -d)"
ORBIT_DATA_DIR="$trial/state" npm start
```

Open the loopback address printed in the terminal. Confirm **Disk demo** and 22 notes. The test Markdown is in `$trial/state/demo`. Stop with Ctrl+C. Reuse the same temporary state path for a restart test. For a custom test vault use [the setup guide](OBSIDIAN-SETUP.md), which explicitly supplies both paths.

## What changed

- The current app uses an HTTP implementation of `VaultRepository` backed by a Next.js Node route and Markdown files. AGY's browser demo is still selectable. The six original cluster positions, camera rig, black hole shader and dust implementation remain in place.
- Whole-note editing supports 900 ms debounced saves, manual save, stale-version checks, non-destructive conflict copies, and recoverable earlier versions. Disk changes propagate to the editor, search and all maps. New folders can be created in settings or while capturing a note.
- Added arbitrary folder paths, root notes, missing-heading warnings, unambiguous link resolution, cached parsing, ranked search and recent notes. Ordinary prose changes can reuse the spatial layout. Structural changes still rebuild relationships.
- All three agent choices use a manual preview. Excerpts start unchecked. Drafts carry a timestamp, agent, reviewed response and source WikiLink. No integration sends note text to a provider.

## Files changed or added

| Area | Files relative to project root |
| --- | --- |
| Configuration | `package.json`, `tsconfig.json`, `.eslintrc.json`, `.gitignore`, `.env.example` |
| App and state | `src/app/api/vault/route.ts`, `src/app/icon.svg`, `src/types/orbit.ts`, `src/context/OrbitContext.tsx` |
| Vault | `src/lib/vault/filesystem.ts`, `http.ts`, `repository.ts`, `demoVaultData.ts` |
| Index and layout | `src/lib/markdown/parser.ts`, `src/lib/markdown/search.ts`, `src/lib/spatial/layouts.ts` |
| Editor and dialogs | `src/components/editor/{NoteDrawer,MarkdownRenderer}.tsx`, `src/components/modals/{WorkspaceModals,AgentHandoffModal}.tsx` |
| Workspace | `src/components/workspace/{Sidebar,MapHud,CustomizePanel,OrbitWorkspace,ListViewFallback,GlobalSearchModal}.tsx` |
| Rendering | `src/components/three/{UniverseCanvas,NoteConstellations}.tsx` |
| Tests | `tests/vault.test.mjs`, `tests/benchmark.mjs` |
| Guidance | `README.md`, `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `docs/{HANDOFF,ARCHITECTURE,OBSIDIAN-SETUP,TEST-RESULTS,PHASE-3-REVIEW}.md` |

## Verification and follow-up

[Results and measurements](TEST-RESULTS.md) cover 11 automated tests, live API and browser checks, and 100 to 5,000 notes. [Architecture](ARCHITECTURE.md) describes storage, trust boundaries and indexing. The [review checklist](PHASE-3-REVIEW.md) prioritizes recovery, native Obsidian interoperability and concurrent edits.

Important limits include single-process operation, the small external-write race before rename, plaintext revisions, the 8 MiB file limit, and full snapshot transfers on changes. File discovery is synchronous. Invalid UTF-8 or inaccessible files can stop refresh until corrected. A tab closing before autosave completes can lose the latest keystrokes. No personal-vault readiness verdict was issued.
