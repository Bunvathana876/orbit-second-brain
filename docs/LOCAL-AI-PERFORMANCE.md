# Orbit Second Brain — Local AI Coexistence & Apple Silicon Performance Report

Date: 2 January 2027  
Repository: `https://github.com/Bunvathana876/orbit-second-brain` (`main`)

---

## 1. Hardware and Environment

- **Machine:** Apple MacBook Pro — **Apple M1 Pro** (10 CPU cores, **32 GiB unified memory**)
- **OS:** macOS 26.5.2 (Darwin 25.5.0, Build 25F84)
- **Runtime:** Node.js `v24.19.0`, Next.js `15.5.31`, React `19`, Three.js / React Three Fiber
- **Browser test harness:** Headless Google Chrome via external Playwright `1.66.1` (`1280×800`, loopback `127.0.0.1`, all external requests blocked)
- **Test data:** Disposable synthetic vaults (`22`, `100`, `1,000`, `5,000`, and `10,000` notes) containing English & Khmer Markdown, YAML frontmatter, dense WikiLinks, and nested folders. Personal vaults were never accessed.

---

## 2. Baseline Performance (Before Local AI Optimization — Commit `e3c749b`)

Captured with [tests/resource-baseline.mjs](../tests/resource-baseline.mjs) on `100` synthetic notes (plus Node scaling up to `10,000` notes):

| Scenario (`100` notes) | Balanced BEFORE | Eco BEFORE |
| --- | ---: | ---: |
| Black Hole idle (3s) | `42.12 ms/s` task CPU · `70.0 draws/s` · `23.3 rAF/s` · `5.7 uploads/s` | `17.73 ms/s` task CPU · `60.0 draws/s` · `20.0 rAF/s` |
| Galaxy idle (3s) | `46.22 ms/s` task CPU · `93.3 draws/s` · `23.3 rAF/s` · `5.7 uploads/s` | `18.07 ms/s` task CPU · `77.3 draws/s` · `19.3 rAF/s` |
| Graph idle (3s) | `0.46 ms/s` · `0 draws/s` | `0.49 ms/s` · `0 draws/s` |
| Reading note (docked, 3s) | `32.11 ms/s` task CPU (`10.74 ms/s` script) · `77.3 draws/s` · `24.3 uploads/s` | `27.51 ms/s` task CPU (`9.84 ms/s` script) · `64.0 draws/s` |
| Rapid typing (39 chars) | `113.03 ms` task · `72` bg WebGL draws | `140.43 ms` task · `56` bg WebGL draws |
| List view (2.5s) | `0 draws/s`, canvas STILL mounted at `1280×800` | `0 draws/s`, canvas STILL mounted at `1088×680` |
| Node `10,000` notes | read `323.28 ms` · index `232.75 ms` · poll `59.84 ms` · RSS `394.8 MiB` | — |

---

## 3. Confirmed Bottlenecks

1. **Continuous idle & docked-reader rendering:** Even in `Eco`, Black Hole and Galaxy drew `60–77 draws/s` continuously while idle and `64 draws/s` while reading a note, consuming GPU memory bandwidth needed by local LLMs.
2. **Spurious WebGL wakeups during editor clicks:** `RenderScheduler` listened on `window` `pointerup` unconditionally, waking the 3D canvas whenever the user clicked inside the note editor or sidebar.
3. **Per-keystroke listener churn & unnecessary Markdown frontmatter parsing:** `OrbitContext` tore down and re-attached `beforeunload`/`pagehide` listeners on every keystroke (`draftContent` in `useLayoutEffect` deps), and `NoteDrawer` ran `parseFrontmatter(draftContent)` on every keystroke even in `Edit` mode or when closed.
4. **Redundant `maskCodeSegments` & prose-edit re-uploads:** `parser.ts` ran `maskCodeSegments()` 4 times per note; prose-only autosaves rebuilt `Object.fromEntries(10,000)` and triggered `NoteConstellations` star-matrix re-uploads.
5. **Retained WebGL context in List view & unused BlackHole shader in Galaxy/Graph:** List view hid `<UniverseCanvas>` via CSS (`display: none`) instead of unmounting it, retaining the GPU framebuffer; `BlackHoleCore` remained mounted in Galaxy/Graph modes.
6. **Filesystem poll syscalls & hidden-tab timers:** `FilesystemRepository.listNotes()` re-verified ancestor directories per subdirectory/file, `snapshot()` allocated a 10,000-element JSON string on every poll, and `startVaultPolling()` kept scheduling timers while `document.hidden` was `true`.

---

## 4. Implemented Optimizations

1. **New `Local AI` performance profile (`local-ai`):**
   - Integrated cleanly into the existing `QUALITY_PRESETS` and **View & graphics** `radiogroup` (`Local AI | Eco | Balanced | Perf | Auto`), preserving `Balanced` as default.
   - Budgets: `0` continuous FPS in Black Hole idle, Galaxy idle, Graph idle, docked reading, docked editing, and hidden tab; wakes immediately on interaction, navigation, resize, or data updates at `28 FPS` (`DPR 0.75` Black Hole / `0.85` Galaxy & Graph, `antialias: false`, `powerPreference: "low-power"`).
   - Disables ambient camera orbit, decorative star pulsing, and continuous shader clocks while keeping the crisp last rendered 3D scene visible and fully interactive.
2. **CPU, React & Editor overhead reduction:**
   - Removed `draftContent` from `exitRescue` and `applySnapshot` `useLayoutEffect` dependency arrays (reading `draftContentRef.current`), eliminating per-keystroke `beforeunload`/`pagehide` listener thrashing.
   - Skipped `parseFrontmatter` in `NoteDrawer` when closed or in `Edit` mode, reused pre-parsed `selectedNote.frontmatter`/`body` when clean in `Read` mode, and deferred live preview strictly in `Split` mode.
   - Gated `RenderScheduler` `window.pointerup` wakeup strictly to `bus.interacting`, and prevented prose-only autosaves from marking `NoteConstellations` dirty.
   - Computed `maskCodeSegments(body)` once per note in `parseNote`, replaced O(N²) array spreads in `buildVaultIndex`, updated `notesById` incrementally on prose-only edits, and skipped `Sidebar` folder grouping when collapsed.
   - Excluded non-text `<input>` controls (`checkbox`, `radio`, `range`) from `isTypingTarget` so `Escape` closes **View & graphics** cleanly.
3. **WebGL, GPU & Unified Memory reduction:**
   - Added a `local-ai` shader tier (`56` raymarch steps, `2` FBM octaves in `BlackHoleCore`; `2` nebula octaves in `CosmicDustField`; `450` sky / `1,100` Milky Way stars; `8×6` compact star cores and `32`-segment reticles).
   - Conditionally mounted `BlackHoleCore` only in `black-hole` mode (disposing geometry & shader material when switching away, matching `CosmicDustField` Galaxy disposal).
   - Unmounted `<UniverseCanvas>` when entering **List view** (`canvasResolution: 0x0`, `PerfMonitor` publishes `0 FPS · Hidden · geo 0 · tex 0`) while keeping `<UniverseCanvas>` mounted with `frameloop="never"` in **Full-Width Reader** to avoid context creation lag on note open/close.
4. **Filesystem & Background Polling reduction:**
   - Validated vault root once and each subdirectory/filename segment once per walk in `FilesystemRepository.listNotes()`.
   - Streamed SHA-256 directly in `snapshot()` (zero intermediate 10,000-element JSON allocations) and coalesced strictly concurrent in-flight multi-tab scans.
   - Eliminated polling timers while `document.hidden === true` and introduced profile-aware idle backoff (`45s` idle in Local AI, `24s` in Eco, `12s` in Balanced; `5s` active while editing, plus immediate `<100ms` sync on `window.focus` / `visibilitychange`).

---

## 5. Modified & Added Files

- Added [tests/resource-baseline.mjs](../tests/resource-baseline.mjs) — Reproducible CPU/WebGL/Node scaling resource harness.
- Added [tests/stability-audit.mjs](../tests/stability-audit.mjs) — 100-transition GPU disposal, 5-profile switch, and 300-cycle V8 retention audit.
- Updated [src/types/orbit.ts](../src/types/orbit.ts) & [src/lib/spatial/performance.ts](../src/lib/spatial/performance.ts) — Added `"local-ai"` profile, declarative ambient/pulse/orbit flags, migration, and normalization.
- Updated [src/components/three/RenderScheduler.tsx](../src/components/three/RenderScheduler.tsx) — Zero-idle support for `ambientAnimation: false`, guarded `pointerup` wakeups, unmount zero-telemetry publish.
- Updated [src/components/three/BlackHoleCore.tsx](../src/components/three/BlackHoleCore.tsx), [src/components/three/CosmicDustField.tsx](../src/components/three/CosmicDustField.tsx), [src/components/three/NoteConstellations.tsx](../src/components/three/NoteConstellations.tsx), [src/components/three/UniverseCanvas.tsx](../src/components/three/UniverseCanvas.tsx) — Local AI shader/geometry tiers, conditional BlackHole mounting, prose-edit stability.
- Updated [src/components/workspace/CustomizePanel.tsx](../src/components/workspace/CustomizePanel.tsx), [src/components/workspace/MapHud.tsx](../src/components/workspace/MapHud.tsx), [src/components/workspace/Sidebar.tsx](../src/components/workspace/Sidebar.tsx), [src/components/workspace/PerfMonitor.tsx](../src/components/workspace/PerfMonitor.tsx), [src/components/workspace/OrbitWorkspace.tsx](../src/components/workspace/OrbitWorkspace.tsx) — Local AI UI controls/badges, collapsed-sidebar guard, List-view WebGL unmount.
- Updated [src/context/OrbitContext.tsx](../src/context/OrbitContext.tsx), [src/components/editor/NoteDrawer.tsx](../src/components/editor/NoteDrawer.tsx), [src/lib/markdown/parser.ts](../src/lib/markdown/parser.ts), [src/lib/vault/filesystem.ts](../src/lib/vault/filesystem.ts) — Typing/editor CPU fixes, single-pass code masking, streaming snapshot hash, hidden-tab timer elimination, profile-aware polling.
- Updated [tests/vault.test.mjs](../tests/vault.test.mjs) & [tests/browser.cjs](../tests/browser.cjs) — Unit and Chrome regression tests for Local AI profile and memory retention.

---

## 6. CPU, GPU, RAM, JS Heap, Node & WebGL Before vs. After

### Browser Scenarios (`100` synthetic notes, `1280×800`)

| Scenario | Balanced BEFORE | Eco BEFORE | **Local AI AFTER** | Improvement (Local AI vs Balanced) |
| --- | ---: | ---: | ---: | --- |
| **Black Hole idle** (task CPU / script) | `42.12 / 14.72 ms/s` | `17.73 / 8.84 ms/s` | **`0.79 / 0.36 ms/s`** | **-98.1% task CPU** |
| **Black Hole idle** (WebGL draws / rAF) | `70.0 / 23.3 /s` | `60.0 / 20.0 /s` | **`0 / 0 /s`** | **-100% WebGL draws** |
| **Galaxy idle** (task CPU / script) | `46.22 / 17.63 ms/s` | `18.07 / 9.77 ms/s` | **`0.05 / 0.00 ms/s`** | **-99.9% task CPU** |
| **Galaxy idle** (WebGL draws / rAF) | `93.3 / 23.3 /s` | `77.3 / 19.3 /s` | **`0 / 0 /s`** | **-100% WebGL draws** |
| **Graph idle** (task CPU / draws) | `0.46 ms/s` · `0/s` | `0.49 ms/s` · `0/s` | **`0.07 ms/s` · `0/s`** | **0 draws/s** |
| **Docked note reading** (script / draws / uploads) | `10.74 ms/s` · `77.3/s` · `24.3/s` | `9.84 ms/s` · `64.0/s` · `0/s` | **`0.37 ms/s` · `0/s` · `0/s`** | **-96.6% script · -100% draws** |
| **Rapid typing (39 chars)** (bg WebGL draws) | `72` draws | `56` draws | **`8` draws** (2 settling frames) | **-88.9% bg draws** |
| **Full-width reader** (draws / server CPU) | `0/s` · `0.2%` | `0/s` · `0.0%` | **`0/s` · `0.0%`** | **0 draws/s** |
| **Hidden tab (2s)** (draws / script / server CPU) | `0` · `0 ms/s` · `0%` | `0` · `0 ms/s` · `0%` | **`0` · `0 ms/s` · `0%`** | **Zero polling timers & 0 draws** |
| **List view** (canvas backing store) | `1280×800` (retained) | `1088×680` (retained) | **`0×0` (unmounted)** | **100% WebGL canvas freed** |
| **Idle Node.js server CPU (100 notes)** | `0.0–2.1%` | `0.0–1.7%` | **`0.0%`** (all idle windows) | **< 1% target achieved** |
| **External Markdown sync latency** | `3,322 ms` | `3,321 ms` | **`3,335 ms`** (active editing) | Instant sync on focus preserved |
| **Khmer search latency** | `20.0 ms` | `17.1 ms` | **`14.9–16.2 ms`** | Faster bilingual search |

### Node.js Dataset Scaling (`22` to `10,000` synthetic notes)

| Notes | Links | Read (ms) | Index (ms) | Poll (ms) | Node Heap (MiB) | Node RSS (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | 38 | `1.93` (was `2.43`) | `16.86` (was `17.51`) | `0.64` (was `0.68`) | `49.2` | `157.9` (was `161.1`) |
| 100 | 194 | `4.38` (was `4.24`) | `3.23` (was `3.20`) | `1.19` (was `1.00`) | `54.2` | `163.2` |
| 1,000 | 1,994 | `35.04` (was `38.56`) | `23.21` (was `25.14`) | `6.77` (was `6.30`) | `58.4` | `178.2` (was `179.6`) |
| 5,000 | 9,994 | `160.17` (was `195.16`) | `110.62` (was `112.08`) | `31.16` (was `30.16`) | `123.7` | `264.2` (was `281.5`) |
| 10,000 | 19,994 | `314.18` (was `323.28`) | `205.64` (was `232.75`) | `51.30–59.64` | `173.6` | `382.1` (was `394.8`) |

### Extended WebGL Disposal & 300-Cycle Memory Stability ([tests/stability-audit.mjs](../tests/stability-audit.mjs))

- **100-transition GPU disposal (`Black Hole → Galaxy → Graph → List → Black Hole` × 25):**
  - `listCanvasCountMax: 0` (WebGL canvas cleanly unmounted in every List transition)
  - `canvasRestoredCount: 1` (cleanly restored on 3D return)
  - WebGL telemetry: `geo 8 tex 1` active → `0 FPS · Idle · Local AI · DPR 0.75` after settling (`0` page errors).
- **300-cycle alternating Edit + Map-Switch stability (`101` synthetic notes, Local AI mode, forced GC):**
  - Collected JS heap: `cycle_24: 11.60 MiB` → `cycle_60: 11.83 MiB` → `cycle_120: 12.80 MiB` → `cycle_180: 12.93 MiB` → `cycle_240: 13.03 MiB` → `cycle_300: 13.26 MiB` (`+0.46 MiB` over the final 180 cycles = `+2.5 KiB/cycle`).
  - Event listeners: **`393` flat** across all 300 cycles (`+0` growth).
  - Retained historical edit cycle markers (`Cycle 1..295` in V8 Heap Snapshot after closing drawer): **`0` (`[]`)**.
- **All 5 Performance Profiles (`Local AI`, `Eco`, `Balanced`, `Perf`, `Auto`):** Verified switching through all 5 profiles preserves unsaved drafts, notes, and UI state with `0` page errors and `0` external requests.

---

## 7. Energy, Thermal & Local AI Inference Coexistence (`UNVERIFIED`)

The following hardware and local-AI inference metrics are **not measured** in this environment and are recorded honestly as **`UNVERIFIED`**:

- **macOS Activity Monitor Energy Impact:** `UNVERIFIED`
- **Physical MacBook SoC Temperature (°C):** `UNVERIFIED`
- **Physical GPU Utilization (%) & Watt Draw:** `UNVERIFIED`
- **Battery Discharge Rate (mW):** `UNVERIFIED`
- **Live Local AI Inference Throughput (`tok/s`, TTFT, swap growth):** `UNVERIFIED` — `/opt/homebrew/bin/llama-cli` is present, but per strict safety rules no model was downloaded, no local server was started, and no personal directories were scanned.

### How to Run Your Own Local AI Coexistence Check

With your own pre-installed local GGUF model (e.g., via `llama-cli`), warm up once and run repeated steady-state synthetic prompt benchmarks across scenarios **A–F** (without Orbit, Orbit `Balanced`, Orbit `Eco`, Orbit `Local AI`, Orbit `List view`, and Orbit while editing a synthetic Markdown note):

```sh
MODEL="/path/to/your/existing-model.gguf"
llama-cli -m "$MODEL" -p "Explain deterministic graph layouts in 3 sentences." \
  -n 128 --temp 0 --seed 42 --no-display-prompt
```

Compare prompt processing (`prompt eval time`), generation (`eval time` tok/s), and `vm_stat` / Activity Monitor Memory Pressure across each Orbit profile.

---

## 8. Recommended Settings for Daily Use Alongside Local AI

- **Running Ollama / LM Studio / llama.cpp / MLX concurrently:** Select **Local AI** in **View & graphics** (`0` continuous idle FPS, `0` docked-editor background draws, `45s` idle poll backoff with instant active resumption via `AdaptiveVaultPoller`). Pairing **Local AI** with the optional **ASCII** visual style additionally unmounts the WebGL2 context completely (`7.66–8.67 MiB` JS heap, `0` idle draws, `0.04–0.55 ms/s` main-thread work; see [ASCII Mode](ASCII-MODE.md)).
- **Maximum unified memory headroom (large 14B–32B local models):** Switch to **List view** — releases the WebGL2 context and GPU framebuffer (`0×0`) completely while keeping search, WikiLinks, backlinks, and Markdown editing instant.
- **Everyday exploration without local LLMs:** Keep **Balanced** (default) or **Eco** on battery.
- **Always run production mode:** `NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 NEXT_TELEMETRY_DISABLED=1 npm run build && npm start`.

---

## 9. Regression Test Results

- `npm test`: **43/43 passed** (`0` failures, `0` skips)
- `npm run typecheck`: **Passed** (`0` errors)
- `npm run lint`: **Passed** (`0` warnings/errors)
- `npm run build`: **Passed** (`/` `57.4 kB`, First Load JS `160 kB`)
- `npm run benchmark`: **Passed** (`100` to `10,000` notes)
- `tests/browser.cjs`: **10/10 Chrome integration blocks passed** (`0` page errors, `0` external requests)
- `tests/resource-baseline.mjs`: **Passed** across `Balanced`, `Eco`, and `Local AI`
- `tests/stability-audit.mjs`: **Passed** (`100` GPU transitions + `300` edit/map cycles + 5-profile switch + visual screenshot review)

---

## 10. Reproduction & Rollback Instructions

### Reproduce Benchmarks

```sh
NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 NEXT_TELEMETRY_DISABLED=1 npm run build
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-save --ignore-scripts --no-audit --no-fund playwright@1.66.1
NODE_PATH="$tools/node_modules" node tests/resource-baseline.mjs --profile=local-ai
NODE_PATH="$tools/node_modules" node tests/stability-audit.mjs --cycles=300
NODE_PATH="$tools/node_modules" node tests/browser.cjs
```

### Rollback

- **In the UI:** Select **Balanced** or **Perf** in **View & graphics** (no data migration required).
- **In Git / Backup:** Revert commits `f0257c7..a5dcce4` or restore from the verified pre-change source backup at `/Users/bunvathana/projects/orbit-backups/orbit-pre-local-ai-20270102-161637`.
