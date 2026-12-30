# Orbit Phase 3 independent review

**30 December 2026 · READY FOR TESTING ONLY**

The daily workflow passed on temporary files, including a real server restart. The strongest reason to keep personal data disconnected is a reproduced loss of pending Obsidian text. A longer delay protected the tested sequence. It cannot coordinate two applications that both have unsaved edits.

## Scope and method

I compared the working tree against a preserved pre-change copy, reviewed project guidance, followed data through the UI, Markdown index, repository and local route, and examined the original map components and video. The baseline had 11 passing tests. It still reproduced the discard, close, native timing, buffer growth and hidden rendering problems. All tests used disposable data. No personal vault, paid provider, push or deployment was used.

## Findings

| Severity | Failure or risk | Action and evidence |
| --- | --- | --- |
| Critical | Native Obsidian held unsaved text while Orbit’s faster autosave published. The native text disappeared. | **Mitigated, still open.** Measured roughly 2 s to native publication. Configured vaults now wait 2.6 s. The repeated race raised a conflict and both versions opened in Obsidian. Disk demo retains 900 ms. Use one editor per file. |
| High | Discarding a dirty note to start a capture, then cancelling capture, saved the discarded text. | Reset the draft and conflict state on discard. Separate successful continuation from discard. Browser regression checks the restored editor and on-disk contents. |
| High | Accepting an immediate reload or close could lose the last edit. Undo during an outstanding save could look clean. | Warn while dirty or saving. Keep pending typing through acknowledgments. Archive exit text separately in local history. Small and large exit checks passed. Delivery is best effort. |
| High | Replacing a directory at the same path could redirect an old server or tab to a different vault. | Bound the live identity to path, device and inode. The old server rejected reads and writes after replacement. The new client key differed. |
| High | A separate writer immediately after rename could make Orbit acknowledge the other writer’s text as its own. | Compare after publication. Return a conflict when observed content differs. Injected overwrite regression passed. There is still a small race between the last pre-write check and rename. |
| High | A browser demo quota error could show an edit as saved only in memory. | Propagate storage failures and update memory only after persistence. Tested simulated quota denial. |
| Medium | A single invalid UTF-8 or hard-linked note interrupted discovery of other notes. | Skip and count rejected Markdown during discovery while continuing to block unsafe file reads and writes. Unreadable directories remain a limit. |
| Medium | Switching modes increased live GPU resources. Hidden canvases kept drawing. The whole workspace subscribed to FPS updates. | Dispose owned geometry and textures, stop covered canvas loops, hide the raycast material from rendering, isolate FPS consumers and remove a duplicate controls update. [Measurements](PERFORMANCE.md) include the 631-second run. |
| Medium | A response could carry over to a different agent or silently fall back to another source. | Pin agent and source while response text is present. Confirm dismissal and avoid automatic source substitution after removal. All three local handoff paths passed. |
| Medium | Crowded map controls clipped in the reader, labels could overlap and hidden controls could retain focus. Large lists mounted every row. | Use container sizing, viewport-aware framing and label bounds, inert background panels, scroll the highlighted search result into view and paginate at 100 rows. Preserved shaders and visual palette. |
| Medium | Empty or extended code fences hid valid links or exposed code examples to the index. Quoted aliases split at commas. | Aligned common fence behavior in reader and parser. Added quoted-list, CR-only editing and code regressions. Complex YAML remains outside the parser’s scope. |
| Low | Delayed dialog close events could shut a newly reopened dialog. Camera inertia continued briefly after Pause. | Ignore stale close events and shorten damping while paused. Immediate capture reopening passed. Paused pixel comparisons showed no further movement in sampled frames. |

## Verification and handoff

- [QA and screenshots](QA.md) includes pass, fail and unverified cases, the native procedure, browser test commands and 13 demo screenshots.
- [Performance](PERFORMANCE.md) includes scan, search, memory, three layout timings, all four scale tests and [raw sustained samples](phase-3-samples.csv).
- [Start Here](../START-HERE.md), [backup and recovery](BACKUP-RECOVERY.md) and [known limitations](KNOWN-LIMITATIONS.md) cover safe use.

At 10,000 files the final run measured 343.43 ms scan, 213.39 ms indexing, 5.05 ms p95 search and 233.93 ms Graph layout. During the 5,000-file sustained run the observed WebGL counters stayed flat. Collected JS heap increased by 2.41 MiB. Physical frame presentation and hardware GPU utilization remain unmeasured.

## Modified or added files

Paths are relative to the local project root. Most of the original project was untracked during review. The list below records the Phase 3 changes.

| Area | Paths |
| --- | --- |
| API and UI styles | `src/app/api/vault/route.ts`, `src/app/globals.css` |
| Storage and index | `src/lib/vault/{filesystem,http,repository,demoVaultData}.ts`, `src/lib/markdown/parser.ts` |
| State | `src/context/OrbitContext.tsx` |
| Editing and handoffs | `src/components/editor/{MarkdownRenderer,NoteDrawer}.tsx`, `src/components/modals/{AgentHandoffModal,WorkspaceModals}.tsx` |
| Map | `src/components/three/{BlackHoleCore,CameraRig,CosmicDustField,NoteConstellations,UniverseCanvas}.tsx` |
| Workspace | `src/components/workspace/{CustomizePanel,GlobalSearchModal,ListViewFallback,MapHud,OrbitWorkspace,Sidebar}.tsx` |
| Tests | `tests/benchmark.mjs`, `tests/vault.test.mjs`, `tests/browser.cjs` |
| Guides and evidence | `README.md`, `START-HERE.md`, `docs/{ARCHITECTURE,BACKUP-RECOVERY,FINAL-REVIEW,KNOWN-LIMITATIONS,PERFORMANCE,QA}.md`, `docs/phase-3-samples.csv`, `docs/screenshots/phase-3/*.png` |

## Next review priorities

1. Back up the entire local workspace separately. At review time Git tracked only the README and three previous screenshots. Preserve local-only files, including the personal planning document, separately.
2. Repeat testing with a restored, disposable copy containing more folders, larger files and attachments. Use one writer per note. Test forced exits, real disk pressure and history restoration on separate hardware before considering personal data.
3. Prioritize durable in-progress draft recovery independent of browser exit events and a clear policy for simultaneous native editing. Profile long tasks during Graph switching on a physical display. Recheck Safari, keyboard focus and a screen reader.

Claude Code is optional. Any reviewer can repeat these tests with the local application. No agent credentials are required.
