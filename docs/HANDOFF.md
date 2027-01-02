# Orbit engineering handoff

## Current setup · 1 January 2027

GitHub main contains the application, lockfile, tests and documentation.
Follow the [isolated disk demo](../README.md#run-the-demo) on Node 24 and the
[Chrome checks](QA.md#environment-and-repeatable-checks). Use a fresh checkout
without local environment files. Expect Disk demo, 22 notes and 38 links.
Keep private vaults disconnected. Check the [task evidence](../UPDATE-LIST.md#finishing-one-task)
for later changes, outstanding device checks and tested commits.

## Resume after roadmap completion · 2 January 2027

All automated roadmap work on `main` is verified and pushed:
- `af82efb` — Demand-based 3D rendering (`frameloop="demand"`), Eco/Balanced/Perf/Auto profiles, GPU disposal, isolated `EditorDraftContext`, adaptive polling, and dev performance monitor ([Performance Optimization](PERFORMANCE-OPTIMIZATION.md)).
- `a1d163e` — Task 19 keyboard/focus polish: View panel focus move/restore on Escape, Performance profile `radiogroup` roving arrows, and `tablist` arrow-key navigation.
- `03a3587` — Task 20 responsive mobile polish: dynamic `dvh` viewport wrappers/modals, modal scroll overflow, and compact landscape-keyboard editor heights.
- `e3c749b` — Task 28: Resolved the confirmed `OrbitProvider` V8 closure-chain memory leak (`39 → 4` retained `VaultIndex` objects after 36 cycles; 100-cycle post-idle heap flattened from `18.37 MiB` to `12.01 MiB`) and added permanent V8 retention regression test to `tests/browser.cjs`.
- `f0257c7..a5dcce4` — Local AI Coexistence & Apple Silicon Efficiency pass: added `Local AI` profile (`0` idle FPS/draws in all modes & docked reading, `-98.1%` to `-99.9%` idle CPU vs Balanced), reduced React/editor/parser overhead, unmounted WebGL in List view (`0×0`), optimized filesystem polling (`45s` Local AI idle backoff, `0` hidden-tab timers), and verified 100-transition GPU disposal + 300-cycle V8 retention ([Local AI Performance](LOCAL-AI-PERFORMANCE.md)).
- `54ce9a8..b10d7b2` — Interactive ASCII Mode & Review Fixes: fixed `Local AI` idle→active vault polling resumption (`src/lib/vault/polling.ts`) and active WebGL counter assertions in `tests/stability-audit.mjs`; added optional Canvas 2D **ASCII** visual style (`visualStyle: "cinematic" | "ascii"`, `asciiDensity: "low" | "medium" | "high"`) with Event Horizon Black Hole, Spiral Bloom Galaxy, orbital Knowledge Graph, real `.pin` markers, unmounted WebGL while in ASCII mode, 12-viewport responsive verification, 6-profile comparative benchmarks, 102-transition cross-style disposal, 300-cycle stability (`0` retained cycles), and `45/45` Node + `11/11` Chrome tests ([ASCII Mode](ASCII-MODE.md)).

Only three human/hardware-only manual checks remain open (`PARTIALLY VERIFIED` in `UPDATE-LIST.md`), plus optional local LLM coexistence benchmarking on your own pre-installed GGUF model:
1. Task 19 — Audible macOS VoiceOver speech output for save/error announcements.
2. Task 20 — Physical phone testing with a real virtual keyboard in portrait and landscape.
3. Task 28 — Physical Mac sleep/wake and multi-hour human daily sessions on a disposable vault.
Keep private vault results out of Git.

## Historical Phase 2 handoff · Codex to Claude Code

The workspace status, timings and instructions below describe the 2026 handoff.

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

## Phase 4.2, 4.2.1 & 4.2.2 update · 2026-12-30

Phase 4.2–4.2.2 strengthened data protection and recovery without changing the approved Phase 3.5 3D UI. Key additions include per-window in-memory session isolation (preventing `window.open` / Duplicate Tab checkpoint collisions), per-session raw Markdown draft checkpoints (handling 6.6 MB multiline drafts without JSON expansion bloat), visible alerts for unreadable drafts, stale-draft conflict protection preventing automatic overwrites, strict read-only discard blocking, immediate `Save as copy` conflicts on external deletion/mid-save races, safe copy naming for Obsidian special characters and long Khmer filenames, queued `Cmd+S` saves during in-flight writes, resilient subdirectory scanning, corrupt `settings.json` quarantine, and read-only history inspection. See [Phase 4.2 Data Protection](PHASE-4.2-DATA-PROTECTION.md) for the complete audit, test evidence (31/31 unit tests + permanent `window.open` checks in `tests/browser.cjs`), backup paths, and fail-fast non-wildcard read-only vault-copy testing steps. Current status: **READY FOR CONTROLLED READ-ONLY TESTING** (separate, backed-up vault copy only).
