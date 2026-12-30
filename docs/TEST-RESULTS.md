# Phase 2 verification · 2026-12-29

Tests used newly created temporary directories on an Apple M1 Pro, Darwin 25.5.0, Node.js 24.19.0, npm 11.17.0 and Next.js 15.5.31. No personal vault was used.

## Commands and evidence

| Check | Result |
| --- | --- |
| `npm test` | 11 tests passed, zero failures or skips |
| `npm run typecheck` | Passed |
| `npm run lint` | Passed with no ESLint errors or warnings. Next.js reports that `next lint` is deprecated |
| `npm run build` | Production build passed with the Node vault route |
| `npm run dev` | Loopback listener confirmed. Homepage returned 200 and isolated snapshot had 22 notes |
| `npm start` | Loopback listener confirmed. Tested disk demo and separate read-only and writable test configurations |
| `npm run benchmark` | Completed all three sizes. Every layout produced one position per note |

A second clean project copy passed `npm ci --offline --no-fund --no-audit` using the local npm cache, then passed all 11 tests, type checking, lint and the production build. npm warned about the locked ESLint version and pending script policy for `fsevents`. No package or install policy was changed. The vault refresh uses polling.

The [automated suite](../tests/vault.test.mjs) covers nested paths, UTF-8 and mixed newlines, BOM and YAML, repository restarts, preferences, favorites, competing edits, recovery, external writes and renames, deletion, duplicate names, aliases, code exclusion, heading targets, search, incremental index invalidation, all layouts, daily notes, all three draft types, demo seeding, traversal, link boundaries, configuration, invalid UTF-8 and request checks. Node reports a module-format detection warning when running TypeScript directly. No extra test runtime was installed.

## Performance

The [benchmark](../tests/benchmark.mjs) writes real synthetic Markdown files before timing. This is one sequential run per size with a fresh repository instance, a warm filesystem cache and a shared Node process. Times are milliseconds. Search reports 105 timed queries across seven terms after seven warmups. Heap and RSS are process readings after garbage collection in MiB. Neither represents peak browser or GPU usage.

| Files | Edges | Scan and read | Index | Unchanged poll | Search median | Search p95 | Heap | RSS |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 194 | 6.35 | 17.84 | 1.27 | 0.04 | 0.06 | 10.0 | 103.9 |
| 1,000 | 1,994 | 34.22 | 22.03 | 5.96 | 0.26 | 0.37 | 15.1 | 127.0 |
| 5,000 | 9,994 | 217.77 | 99.56 | 38.40 | 1.51 | 2.06 | 37.2 | 264.2 |

| Files | Black hole layout | Galaxy layout | Graph layout |
| ---: | ---: | ---: | ---: |
| 100 | 0.51 | 0.31 | 7.82 |
| 1,000 | 0.59 | 0.52 | 27.58 |
| 5,000 | 2.56 | 1.80 | 72.31 |

**Rendering.** A production build in headless Chrome 159 with ANGLE Metal on the M1 Pro at 1440×900, device pixel ratio 1, reported 60 fps in all three modes for 100, 1,000 and 5,000 synthetic benchmark notes. Each measurement read four HUD samples roughly 810 ms apart after 1.8 seconds of settling. With 5,000 actual temporary files and 9,990 links loaded through polling, a separate 3.5-second `requestAnimationFrame` check per mode averaged about 60 callbacks/s. The 95th-percentile intervals were 16.8 ms in Graph and 16.7 ms in Galaxy and Black hole.

These were short steady-state measurements during implementation, before final UI and index refinements. They exclude initial layout stalls, network serialization and user input latency. They do not establish sustained interactive frame rates on a Retina display. The 5,000-note Graph layout alone exceeded a 16.7 ms frame budget.

## Browser and server checks

- The running route accepted same-origin requests, rejected a foreign origin with 403, a stale vault key with 409, and a traversal path with 400.
- Created Today, typed English and Khmer with a NovaChat link, starred the note, and verified the file on disk. A server restart retained the star, daily note, linked Codex draft and backlink. A UI recovery created a separate older copy and preserved the current file.
- Selected one paragraph and excluded another. A stub captured the exact clipboard argument without changing the system clipboard. It matched the visible preview and omitted the unselected paragraph and source path. A pasted sample containing HTML and a Markdown image produced no script or image elements inside the reader.
- Modified a file externally with unsaved text open. **Save as copy** retained both contents. Renamed a different note during typing. Orbit retained the final text in a copy alongside the external rename.
- On a temporary writable vault, created a Khmer note in a nested folder and verified three notes and three connections. Delaying one save response by one second did not replace newer typing. The final text reached the Markdown file.
- On a separate read-only configuration, followed a WikiLink into a Khmer note and confirmed the textarea was read-only. An external edit appeared in the open editor. With WebGL disabled via a browser stub, the list opened without a canvas.
- Examined the 5,000-note desktop map and a 390×844 mobile list and drawer. Fixed clipping of mobile actions and rechecked the final list. An initial favicon 404 was addressed with a local icon.

## Unverified

Native Obsidian behavior, real personal data, clipboard permissions on the host, exhaustive plugin and YAML compatibility, prolonged interactive GPU performance, loss of power, full disk, multiple server processes and operation with the network physically disconnected remain unverified. See [Phase 3 review](PHASE-3-REVIEW.md).
