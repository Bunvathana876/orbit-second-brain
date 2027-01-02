# Orbit update list

Use the [verification table](#finishing-one-task) for tested builds and open checks. Start with a fresh [disk demo](README.md#run-the-demo) for development. Repeat 01–03 before testing any new private copy.

[Next steps](#next-steps) · [Reliability](#reliability) · [Daily use](#daily-use) · [Maps and accessibility](#maps-and-accessibility) · [Performance](#performance-and-maintenance) · [Ideas](#ideas-to-try-later) · [Verification](#finishing-one-task)

## Where Orbit stands

| Evidence | What it establishes |
| --- | --- |
| [Earlier QA](docs/QA.md#follow-up-verification) through `caa9b33` | 31 Node tests and nine Chrome checks passed on synthetic data. Typecheck, lint, production build and benchmark passed. |
| [Data protection](docs/PHASE-4.2-DATA-PROTECTION.md) | Each window has its own draft checkpoints. Stale edits can be saved as copies. A crash before a checkpoint can still lose text. |
| [Duplicate titles and editing](docs/QA.md#phase-441--duplicate-titles-and-ambiguous-links) | Search distinguishes same-named files. Ambiguous links offer a choice. New Note opens with fresh state and undo history stays with its note. |
| [Known limits](docs/KNOWN-LIMITATIONS.md) | Another editor can hold changes Orbit cannot see. Use one editor per note. Keep the original vault disconnected. |

The numbers below give a suggested work order. Unchecked items are proposals or checks awaiting evidence. Private checks apply only to the tested snapshot. Repeat them for any new vault.

## Next steps

### 01–03 · Your private checklist

These steps are optional if you only use the demo. You can work on 04 onward with synthetic notes at any time. Keep private copies, filenames, comparison output and screenshots out of Git.

- [x] **01 · Verify a backup and a restore (4.3).** Save and quit both apps. Follow [Backup and recovery](docs/BACKUP-RECOVERY.md) to preserve the entire vault, hidden configuration, attachments and any existing Orbit state. Restore into a new location. Compare the notes and state separately. **Pass when** both comparisons finish successfully with no content differences, and you can open representative restored files.
- [x] **02 · Inspect an independent copy (4.4).** Follow [the read-only procedure, section 7](docs/PHASE-4.2-DATA-PROTECTION.md#7-instructions-for-safely-testing-a-separate-vault-copy-next-phase). Use a fresh state folder, browser demo off and writes disabled. Confirm **Read-only** before browsing. Try an English and a Khmer query, a nested path, an ambiguous link, a heading, a backlink and all three maps. Verify editing, creation and recovery writes are blocked. **Pass when** the expected notes are accounted for and a comparison against the verified backup after shutdown reports no differences.
- [x] **03 · Record the outcome privately.** Keep the date, build commit, counts, comparison result and any failed steps. Reproduce problems with invented notes before sharing them. **Stop** if the badge is wrong, a comparison fails, an unexpected write succeeds or a note goes missing without explanation. Keep the backup intact. Passing this check leaves the original disconnected.

### First development task

- [x] **04 · Automate the read-only comparison.** Extend [the Chrome suite](tests/browser.cjs) around its existing read-only restart. Snapshot relative paths and file bytes in the synthetic vault immediately before restart. Include a nested note, hidden configuration and a non-Markdown attachment. Browse, open the chooser, inspect recovery and stop the server. Compare the entire fixture, excluding the separate state directory. **Pass when** a deliberate test-only addition, deletion or edit makes the comparison fail, and a normal run leaves the fixture identical. Keep this change in its own commit.

## Reliability

Work through these in order. Give any reproduced data-loss bug priority over the rest.

- [x] **05 · Explain skipped notes.** Expand the existing count into a local report with a reason and a safe next step for each supported failure category. Keep filesystem details behind the server. Test invalid UTF-8, an oversized file and an unreadable folder. Counts must reconcile without exposing absolute paths or note text in logs.
- [x] **06 · Preview recovery before choosing.** In the note drawer, show the saved text and chosen checkpoint side by side, or stacked on narrow screens. Let the reader inspect multiple drafts by time. Cancel must change nothing. Read-only mode must allow inspection only.
- [x] **07 · Make conflicting versions easy to compare.** Label the disk version, local text and last successful save. Simulate a second tab editing or deleting the file. Verify Save as copy preserves both available versions and never overwrites the external edit.
- [x] **08 · Test interruption across a full restart.** With disposable files, terminate the app before a checkpoint, after a confirmed checkpoint and during a save. Record the last recoverable text in each case. Flag any false Saved indicator or loss of a confirmed checkpoint.
- [x] **09 · Protect unfinished New Note forms.** Test reload and crash after filling the title, folder, tags and body. If adding local recovery, keep it per window, explain where it lives and clear it only on successful creation or confirmed discard. Never create a note automatically.
- [x] **10 · Check vault identity on folder replacement.** Replace a synthetic vault at the same path. Confirm the old tab cannot write and inspect whether new sessions can see unrelated settings, history or drafts. Preserve access to legitimate backups before changing identity rules.
- [x] **11 · Show local storage usage.** Display revision and draft counts and approximate disk use. Explain plaintext storage and backup steps. Verify viewing totals never deletes or modifies history.

## Daily use

Try one short routine in the demo for three days. Capture an idea, link it to a project, find it again the next day and review the week. Record which step takes the most effort. Move the matching item up.

- [x] **12 · Insert WikiLinks as you type.** On typing `[[`, show title, alias and folder matches. Insert a path for duplicate titles. Check arrows, Enter, Escape, undo and Khmer input composition.
- [x] **13 · Find broken connections.** List unresolved targets, missing headings and ambiguous links separately. Jump to the source line. Ignore fenced code. Review a proposed correction before changing Markdown.
- [x] **14 · Make search easier to repeat.** Combine the current folder and tag filters with an optional saved search. Reopening it should restore filters while reflecting new and deleted notes.
- [x] **15 · Match daily-note preferences.** Allow a chosen journal folder and a simple local template. Keep the current default. Test midnight, nested folders and repeated Today clicks without duplicating or overwriting a note.
- [x] **16 · Add a weekly review.** Preview the week's daily notes, unfinished checkboxes and unresolved links. Link each item to its source. Create a review note only after confirmation and handle a second run without duplicate entries.
- [x] **17 · Improve Markdown compatibility one case at a time.** Start with relative links, then block references, then local embeds. Use separate fixtures and commits. Preserve raw Markdown, keep remote resources inert and prevent paths from escaping the vault.
- [x] **18 · Make agent handoffs easier to audit.** Show source names and selected excerpt sizes before copying. Verify switching notes cannot include a previous selection and clipboard denial leaves the preview intact. Keep every transfer manual.

## Maps and accessibility

Keep the approved map design. Improve navigation and legibility before adding effects.

- [ ] **19 · Complete a keyboard-only session.** Open search, choose a duplicate title, read a link, dismiss the chooser, edit and return. Verify visible focus, focus restoration, Escape behavior and VoiceOver announcements for saves and errors.
- [ ] **20 · Test the narrow layout on real devices.** Check Safari on Mac and a phone with its keyboard open. Confirm Create, Cancel, conflict actions and the editor remain reachable in portrait and landscape. Record simulated and physical results separately.
- [x] **21 · Check motion and fallback behavior.** Try reduced motion, pause, a background tab and WebGL unavailable. Verify explicit navigation still works and List view can reach the same notes.
- [x] **22 · Improve crowded graphs.** Use long Khmer labels, duplicate titles and a hub with dozens of neighbors. Keep the selected note legible and clickable. Verify Focus → Back restores camera, filters and selection.
- [x] **23 · Explain graph connections.** Let readers inspect the source sentence for a real edge and distinguish it from decorative lines. Confirm repeated links share one edge while retaining every backlink occurrence.

## Performance and maintenance

- [x] **24 · Measure real interaction delays.** Repeat [the benchmark](docs/PERFORMANCE.md) with 100, 1,000, 5,000 and 10,000 notes. Add uneven folders, long notes and dense links. Measure time to usable search, map switch stalls and memory after repeated switches on the same machine.
- [x] **25 · Optimize the measured bottleneck.** If polling dominates, measure changed bytes and scan time. If Graph blocks input, measure layout time separately. Change one cause, rerun 24 and keep the change only if the same workload improves without stale results or broken navigation.
- [x] **26 · Make a clean checkout repeatable.** Run the documented setup with Node 24 in an isolated workspace. Verify the demo starts with 22 notes and the browser suite runs without a personal configuration. Reconcile stale setup and handoff instructions without rewriting historical results.
- [x] **27 · Replace deprecated lint tooling.** Preserve the existing checks when moving away from `next lint`. Run the old and new commands on the same source and a temporary intentional violation. Confirm both catch it before removing the old command.
- [ ] **28 · Run a longer local trial.** On synthetic data, alternate editing, searching, switching maps, sleep/wake and restarting for several sessions. Record missing drafts, slow actions and memory growth. Reproduce each failure independently before changing the app.

## Ideas to try later

Pick one when you can name a recurring problem it solves. Each row suggests a small first experiment.

| If you often… | Try first |
| --- | --- |
| Lose your place after switching projects | Save a named local view with the selected note, camera and filters. Handle a deleted note gracefully. |
| Forget unconnected ideas | Show notes with no resolved links and let the reader dismiss intentional standalone notes. |
| Wonder how two ideas connect | Show the shortest path through resolved links with a source excerpt for each step. |
| Repeat the same note structure | Offer local meeting, study and project templates with a preview. |
| Need a quieter writing space | Try a distraction-free editor with save and conflict indicators always visible. |
| Search by meaning and miss exact words | Collect ten difficult example queries. Compare alias and keyword improvements before considering an optional local semantic index. |
| Collect many attachments | Start with a read-only list of missing local attachment references. Never delete files from this report. |
| Need to rename or move notes | Prototype a dry-run report of affected links, collisions and unresolved references. Defer writes until rollback has been tested. |

Keep cloud sync, automatic AI uploads, unattended edits, bulk rewrites and automatic history deletion outside this plan. Each would change the current privacy or recovery model.

## Finishing one task

1. Select one numbered item. Write down the behavior you expect and reproduce the current problem with synthetic notes outside the repository.
2. Make the smallest change that solves it. Add a regression test for a bug. Preserve loopback access, file boundaries, stale-write checks and recovery.
3. Run `npm test`, `npm run typecheck` and `npm run lint`. Stop the development server before `npm run build`. Follow [QA](docs/QA.md) for Chrome checks. Run `npm run benchmark` for index or layout changes.
4. Review the diff and record the outcome, untested cases and commit in the task's evidence. Check the box only after its acceptance check passes. Keep private verification records local.
5. Move to the next item. If a check fails, keep the item open and record the smallest reproducible example.

| Item | Date and build | Checks passed | Still unverified | Evidence |
| --- | --- | --- | --- | --- |
| 04 | 2027-01-01 · `1890d7d` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | Fixture detects additions, deletions and byte edits. Read-only history disabled. Chrome passed on Node 24 after a route race on Node 26. |
| 05 | 2027-01-01 · `ef78159` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | Invalid UTF-8, oversized, locked folder, hard link and invalid name counts reconcile. Chrome opens the report. |
| 06 | 2027-01-01 · `a0846fc` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | Compared two sessions, selected one, checked narrow stacking, cancellation and inspection-only access. |
| 07 | 2027-01-01 · `cee99ed` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | Two tabs, removal and rename. Saving a copy preserved both available versions. |
| 08 | 2027-01-01 · `5c72674` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | See QA full restart checks. Power failure untested. |
| 09 | 2027-01-01 · `fc3222f` | 31 Node, 9 Chrome, types, lint, build | Synthetic only | Four fields survived reload and a Chrome renderer crash. Creation and confirmed cancel clear the form. Closed tabs are outside scope. |
| 10 | 2027-01-01 · `c60b08d` | 32 Node, 9 Chrome, types, lint, build | Synthetic only | Old tab blocked, new state isolated, original directory reattached. Legacy state preserved for manual recovery. |
| 11 | 2027-01-01 · `98e688e` | 33 Node, 9 Chrome, types, lint, build | Synthetic only | Read-only Chrome totals and byte comparison passed. Symlinks excluded. |
| 12 | 2027-01-01 · `bbe47f7` | 34 Node, 9 Chrome, types, lint, build | Synthetic only | Benchmark passed. Chrome keyboard, undo, folder, duplicate and alias checks passed with simulated Khmer composition. |
| 13 | 2027-01-01 · `cb70566` | 34 Node, 9 Chrome, types, lint, build | Synthetic only | Verified three categories, fenced code exclusion, proposal preview and exact line selection. Edits remain manual. |
| 14 | 2027-01-01 · `3a92a03` | 35 Node, 9 Chrome, types, lint, build | Synthetic only | Chrome reload restored filters and updated results after additions and deletion. |
| 15 | 2027-01-01 · `1cfb596` | 36 Node, 9 Chrome, types, lint, build | Synthetic only | Midnight, nested path, template and repeated Today checks passed. |
| 16 | 2027-01-01 · `4c3f3f9` | 37 Node, 9 Chrome, types, lint, build | Synthetic only | Local Monday to Sunday across years, cancellation, source links and repeat creation checked. |
| 17a | 2027-01-01 · `0b7bfcd` | 38 Node, 9 Chrome, types, lint, build, benchmark | Synthetic only | Relative paths, encoded spaces, root escape and Chrome navigation. |
| 17b | 2027-01-01 · `219130c` | 39 Node, 9 Chrome, types, lint, build, benchmark | Synthetic only | Unique line anchors, duplicate and fenced IDs, CRLF preservation and reader scroll. |
| 17c | 2027-01-01 · `396f5a1` | 40 Node, 9 Chrome, types, lint, build, benchmark | Binary embeds unsupported | Bounded Markdown previews, cycles, remote and escaping paths, exact source comparison. |
| 18 | 2027-01-01 · `b703921` | 40 Node, 9 Chrome, types, lint, build | Synthetic only | Selection resets on source change. Denied clipboard kept the exact preview. Source metadata stays out of copied text. |
| 19 | 2027-01-01 · `fa1a820` | 40 Node, 9 Chrome, types, lint, build | VoiceOver speech for saves and errors | Chrome keyboard-only path, duplicate path search, chooser Escape, edit, save and return passed. Verified status and simulated error alert. |
| 20 | 2027-01-01 · `fe9cb2b` | 40 Node, 9 Chrome, types, lint, build | Physical phone with keyboard in both orientations | Mac Safari 26.5.2 Create, Cancel, edit and conflict copy passed. Simulated Chrome 390×490 and 844×190 passed. |
| 20b | 2027-01-02 · `03a3587` | 43 Node, 9 Chrome, types, lint, build | Physical phone with virtual keyboard in portrait and landscape (PARTIALLY VERIFIED) | Upgraded static `vh`/`h-screen` wrappers and modals to dynamic `dvh` units (`h-dvh`, `100dvh`, `70dvh`, `40dvh`), added explicit modal scroll overflow, and lowered mobile editor minimum height (`140px`). Verified simulated Chrome `390×844`, `390×490`, `844×390`, and `844×190` with 0 horizontal overflow, reachable Create/Cancel/Eco/conflict actions, and 0 page errors. |
| 21 | 2027-01-01 · `a8b67fd` | 40 Node, 9 Chrome, types, lint, build | Chrome reported both automated tabs visible, so background visibility was simulated | Stable frames under reduced motion and pause. Zoom and mode switches changed frames. Simulated hidden draws stopped and resumed. List count and duplicate paths verified. |
| 22 | 2027-01-01 · `a868649` | 40 Node, 9 Chrome, types, lint, build, benchmark | Synthetic only | 64 neighbors, Khmer title and duplicate names. Back restored the selected projection and depth. Exact pose and filters covered in Node. |
| 23 | 2027-01-01 · `9b17d50` | 41 Node, 9 Chrome, types, lint, build, benchmark | Synthetic only | Two repeated links retained two source lines on one edge. Chrome opened the source through the Graph inspector. |
| 24 | 2027-01-01 · `056c510` | 41 Node, 9 Chrome, types, lint, build, benchmark | Single machine, synthetic data | Four sizes from 100 to 10000 with ten links per note. At 10000, first result 1064 ms, first Graph 241 ms, heap 89.5 to 92.7 MiB. See PERFORMANCE. |
| 25 | 2027-01-01 · `cd955e2` | 42 Node, 9 Chrome, types, lint, build, benchmark | Sparse single run slower, see PERFORMANCE | Same 100k links, first Graph 241 to 223 ms, isolated layout 89 to 79 ms. Paired outputs identical. Chrome navigation and changed poll passed. |
| 26 | 2027-01-01 · `02b37a1` | 42 Node, 9 Chrome, types, lint, build, benchmark | Synthetic only | Fresh GitHub clone of cd955e2 on Node 24.19.0 and npm 11.17.0. Disk demo showed 22 notes and 38 links. Chrome ran with external Playwright 1.66.1 and left checkout clean. |
| 19b | 2027-01-01 · `d3ebdc3` | 42 Node, 9 Chrome, types, lint, build | VoiceOver speech pending | Two suite failures reproduced separately. Guarded delayed close events. Five rapid reopen cycles in Chrome and 35 in a separate trial passed. |
| 19c | 2027-01-02 · `a1d163e` | 43 Node, 9 Chrome, types, lint, build, Chrome AX tree | Manual macOS VoiceOver speech output (PARTIALLY VERIFIED) | Added View panel focus move/restore on Escape, Performance profile `radiogroup` roving arrow keys, and `tablist` arrow-key navigation (Note view & map mode). Verified 0 unnamed interactive AX nodes, Khmer keyboard search, status live region (`Note saved`), and full focus restoration. |
| 27 | 2027-01-01 · `a1b8851` | 42 Node, 9 Chrome, types, lint, build | Synthetic only | Old and new CLI passed unchanged source and rejected the same temporary JSX violation on line 1 (react/no-unescaped-entities). ESLint covered all 28 source files. |
| 28 | 2027-01-01 · tested a1b8851 | 42 Node, 9 Chrome, types, lint, build, benchmark | Physical sleep and longer human use pending | Four synthetic sessions with simulated lifecycle freezes and 3/3 confirmed drafts restored across crashes and restarts. Heap growth repeated in 96-cycle trials. See QA. |
| 28b | 2027-01-02 · `e3c749b` | 43 Node, 10 Chrome, types, lint, build, benchmark | Physical Mac sleep/wake and multi-hour human daily use (PARTIALLY VERIFIED) | V8 heap snapshot retainer trace isolated the 96/100-cycle leak to alternating `OrbitProvider` `useCallback` closures chaining prior render scopes (`39` `VaultIndex` / `3,737` `IndexedNote` retained after 36 cycles). Replaced with module-level stable action wrappers (`createStableOrbitActions`) + module-scoped polling/keydown/preference-flush helpers. Retainer trace dropped to `4` `VaultIndex` / `202` `IndexedNote` (`0` prior cycles); 100-cycle heap flattened from `11.14 → 18.37 MiB` to `10.45 → 12.01 MiB` (cycles 48→96 `+0.28 MiB` JIT/browser-only, `0` JS object leak). Verified 25-note open/close, simulated freeze/resume external sync, interrupted save retry, crash+server-restart recovery, multi-tab isolation, and added permanent V8 snapshot retention check to `tests/browser.cjs`. See QA. |
| 28c | 2027-01-02 · `a5dcce4` | 43 Node, 10 Chrome, types, lint, build, benchmark, baseline + 300-cycle stability | Physical Mac sleep/wake, hardware temp/power, live local LLM tok/s (UNVERIFIED) | Added `Local AI` profile (`0` idle FPS / `0` draws in Black Hole, Galaxy, Graph, docked reading & hidden tab; `-98.1%` to `-99.9%` idle CPU vs Balanced), eliminated per-keystroke listener churn & unnecessary `Edit`-mode frontmatter parsing, unmounted WebGL in List view (`0×0`), optimized `parser.ts` & `filesystem.ts` polling (`45s` Local AI idle backoff, `0` hidden-tab timers), and passed 100-transition GPU disposal + 300-cycle V8 retention (`0` old cycles retained, `393` flat listeners). See [Local AI Performance](docs/LOCAL-AI-PERFORMANCE.md). |
| 28d | 2027-01-02 · `54ce9a8..b10d7b2` | 45 Node, 11 Chrome, types, lint, build, benchmark, 6-profile comparative baseline, 102-transition + 300-cycle stability, 12 viewports | Physical Mac temp/power/GPU %, Safari physical spot-check, live local LLM tok/s (UNVERIFIED) | Fixed Local AI idle→active polling resumption (`AdaptiveVaultPoller`) and non-zero GPU counter assertions in `stability-audit.mjs`; implemented optional **ASCII** visual style (`visualStyle: "ascii"`, Event Horizon Black Hole, Spiral Bloom Galaxy, orbital Knowledge Graph, Canvas 2D glyph atlas + precomputed `Float32Array` fields, unmounts WebGL in ASCII/List view). Verified `0` idle draws & `0.04–0.55 ms/s` task time in `ASCII + Local AI` (`7.66–8.67 MiB` heap), `geo 8→8 / tex 1→1` across 102 cross-style transitions, `0` retained old cycles across 300 saves, and `0` overflow across 12 viewports. See [ASCII Mode](docs/ASCII-MODE.md). |
