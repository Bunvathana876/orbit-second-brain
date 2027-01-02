# Orbit QA

## Environment and repeatable checks

The Phase 3 review on 30 December 2026 started from the existing uncommitted workspace. A separate pre-change copy passed its 11 tests and production build. All tests used synthetic data in new locations outside Git. No personal vault, provider key, cloud service, deployment or push was involved.

Test machine and software are listed in [Performance](PERFORMANCE.md). Use Node 24, npm and installed Chrome. Stop any development server first. The browser test expects a production build with the standard filesystem adapter. It starts its own loopback server on 39119, explicitly supplies temporary vault and state directories, restarts read-only, and removes its own test data. Playwright can be installed in a disposable folder without changing the project.

```sh
npm ci
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
export ORBIT_DATA_DIR="$(mktemp -d)/state" NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0
npm test
npm run typecheck
npm run lint
npm run build
npm run benchmark
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-save --ignore-scripts --no-audit --no-fund playwright@1.66.1
NODE_PATH="$tools/node_modules" node tests/browser.cjs
```

## Historical Phase 3 results · 30 December 2026

| Check | Result | Evidence |
| --- | --- | --- |
| [Node regression suite](../tests/vault.test.mjs) | Pass | 18 tests, zero failures or skips. Includes disk faults, process termination before rename, path changes, UTF-8, code fences and a simulated browser storage quota failure. |
| TypeScript, ESLint and production build | Pass | No type errors or lint warnings. Next warns about deprecated `next lint`. Node emits a module-format detection warning for direct TypeScript imports. |
| Production and dev listeners | Pass | Observed `127.0.0.1`. Dev restored four notes read-only. Foreign Origin returned 403, wrong vault 409, traversal and a forbidden save 400. |
| [Chrome end-to-end test](../tests/browser.cjs) | Pass | Real file checks, simulated clipboard success and failure, blocked off-origin requests, zero unexpected page errors. |
| [Benchmark](../tests/benchmark.mjs) | Pass | All four sizes and all layouts. See [measurements](PERFORMANCE.md). |

## Acceptance checks

| Area | Result | Verified behavior and limits |
| --- | --- | --- |
| Launch and selection | Pass | 22-note disk demo. Six visible folders in Black hole and Galaxy. A click at the NovaChat star opened its matching preview. |
| Editing and graph | Pass | Created Today, typed English and Khmer, captured a nested NovaChat project, resolved a previously missing heading link with display alias, checked one graph edge, followed the backlink and returned. Duplicate filenames and ambiguous titles covered by Node tests. |
| Search and favorites | Pass | Searched Khmer, title and tag, tested folder filtering in Node, arrow wrapping and Return in Chrome. Favorite persisted across restart. |
| Markdown preservation | Pass for tested cases | BOM, CRLF and mixed endings, custom YAML, aliases with commas, empty and extended code fences, nested folders and Khmer. HTML stayed inert. A 70,006-character manual save survived reload. |
| Restart | Pass | Stopped and restarted the production process on the same disposable folder. Daily content, three linked drafts, graph mode and star remained. The second run enforced read-only editing. |
| External edits | Pass for disk changes | A clean editor refreshed on poll. Two-tab stale writes, editing while an earlier response was held back, undo, navigation during a save, and renaming during typing retained the expected texts. |
| Concurrent unsaved native buffers | Fail on original build, mitigated | Native test below. No disk protocol can see another editor’s pending keystrokes. |
| Closing and recovery | Pass for tested Chrome exits | Original discard then Cancel persisted discarded text. Original immediate reload lost the final edit. Retests confirmed discard, the close warning, an Unsaved revision, and recovery into a separate file. See size tests below. |
| File boundaries and interrupted writes | Pass for tested cases | Rejected traversal, symlinks, hard links, hidden targets, old vault keys and a directory replaced at the same path. Simulated ENOSPC at rename, SIGKILL before rename, post-rename interference and restored backup tested. |
| Manual handoff | Pass locally | AGY, Codex and Claude Code. Each started with unchecked excerpts. Edited the task, selected one block, excluded another, compared exact preview with clipboard stub, saved three attributed drafts. Repeated same-agent filenames tested in Node. No provider was contacted. |
| Offline and privacy | Pass for blocked browser requests | The browser test intercepted page requests and allowed only Orbit's loopback origin. No automatic external requests observed. Physically disconnected network and real clipboard permissions unverified. |
| Accessibility | Pass for tested interactions | Keyboard search, navigation, capture, Today, sidebar and save. No-WebGL list via browser stub. Pause and reduced motion settled without visible pixel changes in the sampled scene. Screen reader and physical mobile testing remain open. |
| Performance | Pass for measured target | All four sizes exceeded the plan’s 30 fps goal during settled sampling. Initial Graph layout can still stall. See [timings and scope](PERFORMANCE.md). |

## Native Obsidian

Used the installed Obsidian 1.15.1 with a fresh profile, separate home, no third-party plugins and a disposable vault. macOS sandbox rules denied reads and writes under the normal home and blocked outbound IP connections. The first launch failed because nested Electron sandbox initialization was incompatible with the outer sandbox. The isolated test used the outer macOS sandbox with Electron’s internal sandbox disabled. No normal Obsidian profile was opened. Do not reuse this test launch configuration for personal work.

1. Opened a synthetic Practice note in both apps. A native English and Khmer edit appeared in Orbit. An Orbit edit appeared in the native editor. Creating Today added the Journal folder in Obsidian.
2. Started editing in both apps before the native write. At 900 ms Orbit published first. Obsidian’s pending text disappeared from its editor and was absent from both disk and history. An isolated repeat measured about 2,010 ms before the native edit appeared on disk.
3. With the native change committed, **Save as copy** kept both texts and the copy opened in Obsidian. After changing configured-vault autosave to 2,600 ms, repeated nearly simultaneous edits produced a conflict and two verified files. This single sequence does not establish safe concurrent editing.
4. Stopped both apps. Copied notes and state with `ditto`, restored to another folder, compared both trees with `diff -qr` and opened the four restored notes via the read-only dev API.

## Exit and visual checks

- In Chrome, accepting closure after typing saved a small history snapshot. A 70,000-character test initially exceeded the exit queue. After moving large requests to the close warning, three 70,000-character trials and one 1,000,000-character trial retained exact recovery text. These were ordinary browser closes with the server running. Hard termination and browser queue limits still matter.
- Sampled the 35-second local reference video at intervals and compared the warm disc, dark field, folder layout, focused stars and reader. Retained the existing shaders and design. The original 1280×800 reader left 496 px for 521 px of controls. The updated reader had no measured footer overflow.
- Inspected all five Galaxy presets. Compared renders 500 ms apart with a per-channel threshold of three. Ordinary motion changed 137,207 channels in one sample. Paused and reduced-motion samples changed zero after settling. Checked projected label bounds at the captured angles. No intersecting visible label pairs were detected there. This does not cover every camera pose.

## Demo screenshots

| Viewport | Evidence |
| --- | --- |
| 1440×900 | [Black hole](screenshots/phase-3/black-hole.png) · [Galaxy](screenshots/phase-3/galaxy.png) · [Graph](screenshots/phase-3/graph.png) · [Selected star](screenshots/phase-3/preview.png) |
| 1280×800 | [Reader](screenshots/phase-3/reader.png) · [Agent dialog](screenshots/phase-3/handoff.png) · [Khmer search](screenshots/phase-3/search.png) · [No WebGL](screenshots/phase-3/no-gl.png) |
| 390×844 | [List](screenshots/phase-3/mobile-list.png) · [Reader](screenshots/phase-3/mobile-note.png) · [Editor](screenshots/phase-3/mobile-editor.png) · [Sidebar](screenshots/phase-3/mobile-sidebar.png) · [Galaxy](screenshots/phase-3/mobile-galaxy.png) |

See [known limitations](KNOWN-LIMITATIONS.md) for remaining gaps.

## Phase 4.2, 4.2.1 & 4.2.2 data protection update · 30 December 2026

Phase 4.2–4.2.2 audited all storage, autosave, conflict, recovery, and read-only paths and added per-window in-memory session IDs (`WINDOW_SESSION_ID`, immune to `window.open` and Duplicate Tab `sessionStorage` cloning), per-session raw Markdown draft checkpoints (`<state>/<vaultHash>/drafts/<noteHash>/<sessionId>.md` + `.meta.json` + session-scoped `localStorage` shadow), stale-draft conflict protection, unreadable-draft alerts, strict read-only discard blocking, immediate deleted/mid-save conflict handling, safe copy naming for special Obsidian and long Khmer filenames, queued rapid manual saves, resilient subdirectory scanning, corrupt `settings.json` quarantine, permission preservation, and parent directory `fsync()`.

- `npm test`: **31/31 passed** (22 prior + 6 Phase 4.2 + 3 Phase 4.2.1 suites).
- `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run benchmark`: **all passed**.
- `tests/browser.cjs` (now including permanent `window.open` session isolation, stale-draft conflict, refresh recovery, and read-only preservation checks) and the Phase 4.2.1 corrupt-draft browser check: **all passed** (zero console/page errors, approved Phase 3.5 3D modes verified unchanged).
- Full audit, test results, backup paths (`../orbit-backups/orbit-pre-phase4.2-20261230-152247`, `../orbit-backups/orbit-pre-phase4.2.1-20261230-160345`, `../orbit-backups/orbit-pre-phase4.2.2-20261230-162824`), and fail-fast non-wildcard controlled read-only testing instructions are recorded in [Phase 4.2 Data Protection](PHASE-4.2-DATA-PROTECTION.md).

## Phase 4.4.1 — Duplicate titles and ambiguous links

In a temporary production build with synthetic data, all 31 Node tests and eight Chrome browser checks passed. Typecheck, lint, build and the indexing benchmark passed. At 10,000 notes the index took 219.83 ms, with median search at 3.61 ms and p95 at 4.92 ms.

The read-only browser test opens one of two identically named notes by path, dismisses the WikiLink chooser with Escape, then opens the other match and verifies that the source Markdown is unchanged. Choosing a destination only navigates for this visit. The index keeps ambiguous links unresolved until the Markdown identifies a unique note. No personal notes or copies were used for this phase.

## Phase 4.5D.1 — Editor reliability corrections · 30 December 2026

Verified against newly created disposable synthetic vaults only (pre-change backup: `../orbit-backups/orbit-pre-phase4.5d1-20261230-193735`, mode `700`):

- **Issue A (New Note modal reset race — confirmed application bug):** In [WorkspaceModals.tsx](../src/components/modals/WorkspaceModals.tsx), calling `dialog.showModal()` inside `useEffect` in the same tick as `setTitle`/`setFolder`/`setBodyInput` allowed immediate typing or duplicate-title submission on reopen to be cleared when the reset render committed. Fixed by mounting a dedicated `NewNoteDialog` only while open so form state initializes synchronously from prefill props before `showModal()` runs.
- **Issue B (Undo / Redo investigation — test assertion granularity mismatch + per-note isolation hardening):** Controlled comparison against a plain native `<textarea>` in Chrome/Playwright confirmed native `Cmd+Z` / `Cmd+Shift+Z` undo and redo work in Orbit's controlled `<textarea>` (`0` programmatic DOM `.value` overwrites during typing, working on both LF and CRLF notes, before autosave, after autosave, and while a save request is in flight). Phase 4.5D's earlier `false` result stemmed from asserting that a single `Cmd+Z` reverts an entire multi-character token in one step, whereas Blink's native editing engine splits undo entries across per-keystroke React re-render intervals. Native browser undo/redo is preserved without a custom undo stack, and `key={selectedNote.id}` was added to `#orbit-markdown-editor` in [NoteDrawer.tsx](../src/components/editor/NoteDrawer.tsx) to guarantee DOM undo/redo isolation across direct Edit-mode note switches.
- **Verification:** `npm test` (**31/31 passed**), `npm run typecheck` (**passed**), `npm run lint` (**passed**, 0 warnings/errors), `npm run build` (**passed**), and `tests/browser.cjs` (**9/9 integration blocks passed**, including the new permanent regression block covering rapid New Note reopen/cancel/identical-title/prefill and consecutive native undo/redo before autosave, after autosave, during in-flight save, and across note switches).

### Follow-up verification

Both changes were tested separately in disposable production builds. Each passed 31 Node tests, typecheck, lint, build and the benchmark. Chrome passed all eight checks for duplicate-title navigation and all nine after the editor fixes. The editor check also confirms that declining the Escape discard prompt preserves the title and that undo during a delayed save writes the restored text back to disk. The final 10,000-note run indexed in 213.44 ms with median search at 3.70 ms and p95 at 5.85 ms.

### Full restart checks · 1 January 2027 · cee99ed

Used a disposable vault and state folder, Node 24, production Next and a fresh Chrome profile after each forced server exit. The saved starting text was `saved`. A temporary server-only test hook interrupted the synthetic target just before rename. A separate browser test held back the response after publication.

| Interruption | Disk after restart | Recoverable text |
| --- | --- | --- |
| Unsaved, before the first checkpoint | saved | Only `saved`. The last keystrokes were lost. |
| Successful checkpoint response | saved | Restore draft returned `pending After`. |
| During save, immediately before rename | saved | Restore draft returned `pending MidSave`. |
| After publication while the UI showed Saving | pending InFlight | The new file opened directly. |

No confirmed checkpoint was lost and no premature saved indication was observed. The first attempt to interrupt rename missed the canonical temporary path. The repeat verified termination at the intended call. These checks simulate process failure, not power loss.

## Synthetic session trial · 1 January 2027

Production build `a1b8851`, Node 24.19.0, headless Chrome, 101 temporary notes,
separate writable test state. Each of four fresh browser and server sessions
searched for the same note, checked the editor against disk, changed a link
and Khmer text, saved with Command+S, checked the file and switched maps
24 times. Every eighth cycle froze the page via Chrome DevTools for four
seconds, resumed it and searched for the linked note. The first three sessions
ended with a renderer crash after a successful draft checkpoint. On each restart
the recovered draft matched exactly and saved successfully. No page errors.
The four sessions took 135 seconds in total.

| Session | Max search / save / map / resumed search (ms) | Collected JS heap after 6 / 12 / 18 / 24 cycles (MiB) |
| --- | --- | --- |
| 1 | 148 / 75 / 77 / 66 | 10.6 / 11.5 / 12.2 / 13.0 |
| 2 | 92 / 57 / 77 / 66 | 10.7 / 11.5 / 12.2 / 13.0 |
| 3 | 85 / 59 / 78 / 254 | 10.7 / 11.6 / 12.2 / 12.9 |
| 4 | 86 / 57 / 77 / 79 | 10.7 / 11.5 / 12.1 / 12.9 |

Search time includes opening a result, save time includes polling the file
at 50 ms intervals and switch time includes two animation frames.

### Memory follow-up

On a new fixture, 96 uninterrupted edit and map cycles with a four-second
page freeze every 24 cycles grew from 11.5 MiB at cycle 12 to 19.8 at
cycle 96 and 19.5 after 15 seconds idle. No save mismatch occurred.
The slowest resumed search took 76 ms. A second run without freezes,
with 200 ms between switches, reproduced the increase from 11.3 to 19.6 MiB.
That run held at 773 DOM nodes and 419 listeners at all eight samples.
Two controls used fresh fixtures and the same forced collection method.

| Workload | Cycle 12 | Cycle 48 | Cycle 96 |
| --- | ---: | ---: | ---: |
| Edit and search only | 10.3 | 11.3 | — |
| Map switches only | 9.3 | 9.8 | 9.9 |
| Edit, search and switch without freezes | 11.3 | 15.5 | 19.6 |

The combined workload merits a retained-object profile. These short trials
cannot establish whether memory eventually stabilizes. No application changes
were made from this evidence. Actual Mac sleep and wake, power failure,
and extended human use remain unverified. For the physical check use only
a disposable vault, confirm a checkpoint before sleep, wake the Mac,
compare editor text with the expected draft, save, restart and compare disk bytes.

## Task 28 memory leak resolution & extended reliability · 2 January 2027

### Root cause (V8 Heap Snapshot retainer trace)

A 36-cycle combined Edit + Search + Map-Switch V8 heap snapshot on 101 synthetic notes confirmed **39 retained `VaultIndex` objects and 3,737 (`37 × 101`) retained `IndexedNote` objects** after forced GC. Retainer paths traced through an alternating chain of V8 shared lexical `Context` scopes inside `OrbitProvider` (`src/context/OrbitContext.tsx`): each edit recreated editor-dependent `useCallback` handlers while capturing map-dependent `useCallback` handlers from the prior render, and each map switch did the reverse, zipping together an unbounded linked list of every previous render's `VaultIndex`.

### Fix

Replaced all `useCallback` action closures inside `OrbitProvider` with a single module-level `createStableOrbitActions(actionsRef)` factory (whose closures capture only `actionsRef`, never `OrbitProvider`'s render lexical scope) and moved the long-lived background polling loop, global `keydown` listener, and preference flush helper to module scope. Every render immediately overwrites `actionsRef.current`, releasing the prior render's `VaultIndex` on the next GC.

### Before vs. after verification (101 synthetic notes, forced GC)

| Metric | Before (`af82efb` / `03a3587`) | After (Task 28 fix) |
| --- | ---: | ---: |
| 36-cycle retained `VaultIndex` objects | 39 | **4** (current + React Fiber alternate only) |
| 36-cycle retained `IndexedNote` objects | 3,737 | **202** (`2 × 101`, zero prior cycles) |
| 36-cycle retained old cycle strings (`Cycle 1..35`) | 35 | **0** (only final `Cycle 36`) |
| 100-cycle collected JS heap (cycle 12 → 48 → 96 → 100 → 5s idle) | `11.14 → 14.76 → 18.03 → 18.37 → 18.37 MiB` | **`10.45 → 11.72 → 12.00 → 12.22 → 12.01 MiB`** |
| Heap growth across cycles 48 → 96 (48 cycles) | `+3.27 MiB` (`+68 KiB/cycle`) | **`+0.28 MiB`** (V8 JIT/Blink metadata; `object:Object` `+0.34 KiB/cycle`) |
| DOM nodes / listeners / timers / WebGL geo / tex | `603 / 398 / 1 / 6–11 / 1` | `603 / 397–399 / 1 / 7–11 / 1` |

### Extended reliability trial & regression checks

- **Extended synthetic reliability trial:** Verified 25-note repeated open/close + 25 map switches, simulated Chrome page lifecycle freeze/resume with external Markdown modification syncing immediately on wake, interrupted save error banner + paused autosave + clean manual `Cmd+S` retry (2 total save attempts, 0 duplicate writes), abrupt tab crash (`runBeforeUnload: false`) + full Orbit server restart recovering the confirmed draft cleanly, and two concurrent tabs editing the same note with conflict copy preservation (`0` page errors, `0` external requests).
- **Permanent regression test:** Added an 18-cycle alternating Edit + Map-Switch V8 heap snapshot retention check to `tests/browser.cjs` (`PASS alternating edit/map-switch memory retention check`, asserting `0` retained old cycle markers after forced GC).
- **Full suite:** `npm test` **43/43**, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run benchmark` (10k notes: index `220.62 ms`, search median `3.53 ms`, p95 `5.14 ms`, Graph layout `79.2 ms`), and `tests/browser.cjs` **10/10** all passed.
- **Still unverified:** Physical Mac sleep/wake, power failure, and multi-hour human daily sessions remain manual checks.

## Local AI Coexistence & Apple Silicon Efficiency · 2 January 2027

- Added the **Local AI** performance profile (`local-ai`) alongside `Eco`, `Balanced`, `Perf`, and `Auto` (commits `f0257c7`, `36517c1`, `c572529`, `f65502e`, `274d0c8`, `a5dcce4`).
- Measured via [tests/resource-baseline.mjs](../tests/resource-baseline.mjs): Local AI mode reduces Black Hole idle task CPU from `42.12 → 0.79 ms/s` (`-98.1%`) and Galaxy idle from `46.22 → 0.05 ms/s` (`-99.9%`) with **`0` WebGL draws/s**, **`0` rAF/s**, **`0%` idle server CPU**, and `0×0` unmounted WebGL canvas in List view.
- Measured via [tests/stability-audit.mjs](../tests/stability-audit.mjs): **100-transition GPU disposal** (`Black Hole → Galaxy → Graph → List → Black Hole` × 25) passed with `listCanvasCountMax = 0` and restored canvas `1`; **300-cycle alternating edit + map-switch** held listeners flat at `393`, collected JS heap `11.60 → 13.26 MiB` (`+0.46 MiB` across the final 180 cycles), and retained **`0`** historical edit cycles in V8 heap snapshots.
- Full before/after tables, reproduction steps, and honestly marked `UNVERIFIED` hardware/local-AI inference metrics are documented in [Local AI Performance](LOCAL-AI-PERFORMANCE.md).

## Interactive ASCII Visual Style & Review Fixes · 2 January 2027

- Fixed `Local AI` idle→active vault polling delay via `AdaptiveVaultPoller` (`src/lib/vault/polling.ts`, commit `54ce9a8`) and active GPU counter validation in `tests/stability-audit.mjs` (commit `9dda0a6`).
- Implemented optional Canvas 2D **ASCII** visual style (`visualStyle: "ascii"`, commits `dc17dc4..b10d7b2`): Event Horizon Black Hole, Spiral Bloom Galaxy, interactive orbital Knowledge Graph, shared glyph atlas, precomputed `Float32Array` fields, unmounted WebGL during ASCII/List view, and real `.pin` note/folder markers.
- Verified **`45/45` Node tests**, **`11/11` Chrome integration blocks**, `tsc --noEmit`, `eslint src`, production build (`/` `59.9 kB`, First Load JS `163 kB`), 10,000-note benchmark (`index 241.81 ms`, `search median 4.37 ms`, `p95 5.84 ms`), **102 cross-style transitions** (`geo 8→8`, `tex 1→1`, `listCanvasCountMax = 0`, `asciiCellsObserved = 6196`), **300-cycle alternating edit + map-switch** in `ASCII + Local AI` (`jsHeap 11.53→12.40 MiB`, `381` flat listeners, `0` retained old cycles), **12 viewports** (`1920×1080` down to `375×667` and `844×390`, `0` overflow), and **7-configuration comparative benchmarks** (`0` idle draws and `0.04–0.55 ms/s` task time in `ASCII + Local AI`).
- Full comparison tables, trade-offs, synthetic screenshots, and honestly marked `UNVERIFIED` hardware metrics are documented in [ASCII Mode](ASCII-MODE.md).
