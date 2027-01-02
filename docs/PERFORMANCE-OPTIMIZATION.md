# Orbit Second Brain — Performance & Energy Optimization Report

**Date:** 1 January 2027  
**Target hardware:** MacBook · Apple M1 Pro · macOS 25.5.0 · Node v24.19.0 · Chrome WebGL2 (Metal)  
**Pre-optimization safety backup:** `../orbit-backups/orbit-pre-perf-opt-20270101-181755` (mode `700`)  
**Testing data:** Disposable synthetic demo vaults and generated 100 / 1,000 / 5,000 / 10,000-note benchmarks only. No personal vault or real notes were accessed.

---

## 1. Root Causes of Excessive Resource Consumption

Profiling the production build at `1440×900 @2x` Retina identified five concrete causes of heat, GPU load, CPU usage, and memory churn:

1. **Unconditional 60 FPS `frameloop="always"` rendering (`UniverseCanvas.tsx`):**
   - WebGL rendered 60 full frames per second even when motion was **Paused** (`60.3 FPS`, `1,086` draws / 3s), when **Graph mode** was completely stationary (`60.0 FPS`, `1,680` draws / 4s), when `prefers-reduced-motion` was active, when idle for minutes, or while typing in the docked Markdown editor (`59.2 FPS` behind the drawer).
   - In **Black Hole** mode, every frame executed a 124-step Schwarzschild null-geodesic fragment raymarcher with 4-octave FBM noise at `1.35×` DPR (`1944×1215` pixels).
2. **Per-frame full-vault matrix & buffer uploads (`NoteConstellations.tsx`, `UniverseCanvas.tsx`):**
   - Even after every note star settled, `NoteConstellations` iterated over all `N` notes every frame, recomputing `Matrix4` transforms and re-uploading `coreMesh`, `haloMesh`, `hitMesh`, and `lineBuffers` to the GPU 60 times/sec—driving **308.9 ms/s main-thread task time (`272.3 ms/s` JS)** at 10,000 notes idle.
   - `LabelProjectionSync` projected and mutated DOM styles for ~40 labels 60 times/sec even when the camera and layout had not moved.
3. **React context re-renders on every keystroke and FPS sample (`OrbitContext.tsx`):**
   - `draftContent` lived in the root `OrbitContext` value, causing every keystroke in the Markdown editor to re-render `OrbitWorkspace`, `MapHud`, `Sidebar`, `CustomizePanel`, `UniverseCanvas`, and modals (`250.7 ms/s` task CPU during typing).
   - `setFps` lived inside `OrbitProvider`, re-rendering the root provider every 0.75s even when no FPS readout was visible.
4. **Unbatched ghost geometry & always-resident Galaxy VRAM (`CosmicDustField.tsx`, `NoteConstellations.tsx`):**
   - The 13,200-star Milky Way buffer and nebula planes remained allocated in GPU memory while working in Black Hole or Graph modes.
   - Each unresolved WikiLink ghost created separate `<octahedronGeometry>`, `<BufferGeometry>`, and materials instead of batched instanced/line draw calls.
   - `BlackHoleCore` used a 4,608-triangle bounding sphere (`48×48`) for an analytically raymarched sphere.
5. **Fixed 3.5s vault polling & eager modal bundles (`OrbitContext.tsx`, `OrbitWorkspace.tsx`):**
   - Vault snapshots polled disk every 3.5s indefinitely even during idle sessions.
   - `AgentHandoffModal` and `ListViewFallback` were eagerly bundled and mounted before first use.

---

## 2. Major Optimizations Implemented

### Intelligent Demand Rendering (`RenderScheduler.tsx`, `CameraRig.tsx`, `UniverseCanvas.tsx`)
- Switched `<Canvas>` from `frameloop="always"` to `frameloop={isHiddenOrCovered ? "never" : "demand"}`.
- Added a single centralized `RenderScheduler` using one gated `setTimeout` + R3F `invalidate()` (zero idle `requestAnimationFrame` spinning):
  - **Dragging / zooming / transitions / damping:** up to `60 FPS` (Balanced/Performance) or `30 FPS` (Eco).
  - **Active ambient animation (3s after interaction):** `30 FPS` (Balanced), `15 FPS` (Eco), `60 FPS` (Performance).
  - **Idle ambient animation:** `12 FPS` (Balanced), `10 FPS` (Eco), `20 FPS` (Performance).
  - **Docked note editing background:** `10 FPS` (Balanced), `8 FPS` (Eco), `12 FPS` (Performance), or `0 FPS` when paused / in Graph mode.
  - **Paused, `prefers-reduced-motion`, settled static Graph, hidden tab, full-width reader, or List view:** **`0` continuous FPS**.
- Replaced Drei's `OrbitControls` wrapper with direct `three-stdlib` `OrbitControls` integration in `CameraRig.tsx` so steady ambient auto-orbit uses time-clamped rotation (`Math.min(delta, 0.12)`) without triggering `change -> invalidate()` at 60Hz—preserving smooth damping and preventing jumps after pause/resume.

### Performance Profiles & Migration (`src/lib/spatial/performance.ts`, `CustomizePanel.tsx`)
- Added **Eco**, **Balanced (default)**, **Performance**, and **Auto** profiles directly inside the existing **View & graphics** panel.
- **Auto** adapts between `performance` ↔ `balanced` ↔ `eco` using smoothed frame CPU cost, `prefers-reduced-motion`, and optional Battery Status API (only when supported and discharging ≤ 25%), with 3-window downgrade hysteresis and a 12-second upgrade cooldown to prevent oscillation.
- Automatically migrates saved `lowPowerMode: true` preferences to `performanceProfile: "eco"` and keeps `lowPowerMode` synchronized for backward compatibility.

### Shader, GPU Memory & Scene Optimizations
- **`BlackHoleCore.tsx`:** Reduced raymarch bounding sphere from `48×48` (4,608 tris) to `24×24` (1,152 tris), replaced inner-loop `sqrt`/division with `inversesqrt(r2)`, and scaled geodesic steps (`64` Eco / `92` Balanced / `120` Perf) and FBM octaves (`3` Eco / `4` Balanced & Perf) while preserving the visual design, Doppler beaming, and photon ring. Added explicit material disposal.
- **`CosmicDustField.tsx`:** Lazily mounts & disposes the Milky Way starfield and nebula/bulge planes only while in Galaxy mode; adapts star counts by profile and vault size; scales nebula FBM octaves in Eco; explicitly disposes all geometries and `ShaderMaterial`s.
- **`NoteConstellations.tsx`:** Added settled-position convergence and 3 fast paths (zero work when static; 1-star pulse update; angle-threshold billboard updates at >1,000 notes). Batched unresolved ghost nodes into 1 `InstancedMesh` + 1 `lineSegments`. Explicitly disposes all shared geometries and textures.
- **`LabelProjectionSync` (`UniverseCanvas.tsx`):** Caches camera view-projection matrix + viewport + revision key to skip DOM writes completely when static.

### React, Telemetry, Polling & Bundle Optimizations
- **`OrbitContext.tsx` & `NoteDrawer.tsx`:** Isolated `draftContent` into `EditorDraftContext` (`useEditorDraft()`) so typing in the Markdown editor no longer re-renders `UniverseCanvas`, `MapHud`, `Sidebar`, or modals.
- **`perfTelemetryStore`:** Replaced `OrbitProvider`'s `fps` React state with an external `useSyncExternalStore` telemetry bus (`0` provider re-renders, `0` detailed `gl.info` / heap queries when the developer monitor is disabled).
- **Adaptive vault polling:** Polls every 3.5s while editing or recently active, backs off to 12s after 20s idle, pauses when the tab is hidden, and syncs immediately on window focus / visibility return.
- **`OrbitWorkspace.tsx`:** Dynamically imports `AgentHandoffModal`, `ListViewFallback`, and `PerfMonitor` only when opened.
- **`PerfMonitor.tsx`:** Added an opt-in developer performance monitor (disabled by default in **View & graphics**) displaying actual FPS, render state, active profile/tier, DPR, draw calls, triangles, geometries, textures, and JS heap MiB.

---

## 3. Before-and-After Performance Comparison

All browser measurements were recorded on the production build (`next start -H 127.0.0.1`) using Chrome WebGL2/Metal at `1440×900 @2x` Retina via CDP (`Performance.getMetrics`) and instrumented WebGL2 call counters.

| Scenario (Balanced default unless noted) | Baseline FPS | Optimized FPS | Baseline GL Draws | Optimized GL Draws | Baseline Task CPU (ms/s) | Optimized Task CPU (ms/s) | Baseline JS CPU (ms/s) | Optimized JS CPU (ms/s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Black Hole idle (4s) | 60.2 | **11.7** (-80.6%) | 1,446 | **282** (-80.5%) | 103.8 | **50.7** (-51.2%) | 34.9 | **20.7** (-40.7%) |
| Black Hole Eco idle (3s, 0.85× DPR) | 60.2* | **9.7** (-83.9%) | 1,085* | **232** (-78.6%) | 103.8* | **26.8** (-74.2%) | 34.9* | **16.4** (-53.0%) |
| Black Hole dragging (2s) | 60.2 | **59.6** (smooth) | 822 | **834** | 96.9 | 105.8 | 30.8 | 35.7 |
| Black Hole Eco dragging (2s) | — | **30.0** (capped) | — | **512** | — | 112.0 | — | 39.3 |
| Black Hole **paused** (3s) | 60.3 | **0.0** (-100%) | 1,086 | **0** (-100%) | 53.8 | **1.2** (-97.8%) | 32.7 | **0.6** (-98.2%) |
| Black Hole **reduced motion** (3s) | — | **0.0** | — | **0** | — | **1.7** | — | **0.9** |
| Galaxy idle (4s) | 60.0 | **11.5** (-80.8%) | 1,920 | **368** (-80.8%) | 93.6 | **54.4** (-41.9%) | 37.2 | **23.1** (-37.9%) |
| Graph idle (4s, settled) | 60.0 | **0.0** (-100%) | 1,680 | **0** (-100%) | 38.1 | **4.3** (-88.7%) | 23.1 | **0.5** (-97.8%) |
| Docked editor typing (46 chars) | 59.2 | **23.5** (-60.3%) | 264 | **96** (-63.6%) | 250.7 | **157.4** (-37.2%) | 137.8 | **80.8** (-41.4%) |
| Full-width reader (3s) | 0.0 | **0.0** | 0 | **0** | 8.3 | **5.7** (-31.3%) | 5.2 | **3.2** (-38.5%) |
| 10,000-note Black Hole idle (3s) | 60.0 | **11.7** (-80.5%) | 1,080 | **210** (-80.6%) | 308.9 | **56.3** (-81.8%) | 272.3 | **21.5** (-92.1%) |

*\*Baseline Eco row compares against baseline default Black Hole idle normalized to 3s.*

### Memory, GPU Resource & Scale Measurements

| Metric | Baseline | Optimized | Result |
| --- | --- | --- | --- |
| Black Hole canvas pixel budget (`1440×900 @2x`) | `1944×1215` (2.36M px) | `1655×1035` Balanced (1.71M px) / `1224×765` Eco (0.94M px) | **-27.5%** px (Balanced) / **-60.4%** px (Eco) |
| Galaxy / Graph canvas pixel budget (`1440×900 @2x`) | `2520×1575` (3.97M px) | `1944×1215` Balanced (2.36M px) | **-40.5%** pixels per frame |
| Idle DOM node count (22-note demo) | 723 nodes | **583 nodes** | **-19.4%** DOM nodes |
| Docked editor JS heap / DOM nodes | 14.12 MiB / 955 nodes | **12.47 MiB / 815 nodes** | **-11.7%** heap / **-14.7%** nodes |
| 10-cycle mode switch (30 switches, post-GC heap) | — | `9.91 → 10.46 MiB` (`+0.55 MiB`) | Flat for switch-only workload |
| 100-cycle combined edit + search + map switch (101 notes) | `11.3 → 19.6 MiB` (96 cycles, `a1b8851`) | `11.14 → 18.37 MiB` (`geo 6–11`, `tex 1`, `603` DOM, `398` listeners, `1` timer) | Pre-existing `OrbitProvider` V8 closure-chain retention (`39` `VaultIndex` objects); tracked & fixed separately in Task 28 |
| 10-cycle mode switch WebGL geometries / textures | — | `9 geo / 1 tex → 9 geo / 1 tex` | **+0 geometries, +0 textures (0 GPU leaks)** |
| Hidden tab (simulated `document.hidden`, 2s) | — | `0` draws in 2s → `222` draws on resume | True 0 FPS when hidden; instant resume |
| External Markdown sync under adaptive polling | — | Detected in `2,880 ms` | Responsive active sync preserved |
| Long tasks (`>50ms`) across all tested scenarios | 0 | **0** | Smooth across 22 to 10,000 notes |
| Chrome 100 / 1k / 5k / 10k idle task CPU (ms/s) | 308.9 (at 10k) | **59.0 / 54.6 / 60.3 / 56.3** | Flat O(1) idle CPU from 100 to 10,000 notes |
| Node benchmark (`10k` notes: index / search median / heap) | 217.8 ms / 4.29 ms / 70.3 MiB | **219.3 ms / 3.37 ms / 70.8 MiB** | Preserved fast indexing & search |
| Hardware MacBook SoC temperature (°C) | UNVERIFIED | UNVERIFIED | Not exposed to automated browser/Node scripts |
| Hardware GPU % utilization / battery draw (mWh) | UNVERIFIED | UNVERIFIED | Not directly measurable without privileged `powermetrics` |

---

## 4. Verification Results

- `npm test`: **43/43 passed** (includes new unit suite for `lowPowerMode` migration, `AutoTierController` hysteresis/cooldown, DPR caps, and `FilesystemRepository` preference persistence).
- `npm run typecheck`: **Passed** (`0` errors).
- `npm run lint`: **Passed** (`0` warnings/errors).
- `npm run build` (`NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 NEXT_TELEMETRY_DISABLED=1`): **Passed** (`/` `56.4 kB`, First Load JS `159 kB`).
- `npm run benchmark`: **Passed** across 100, 1,000, 5,000, and 10,000 notes.
- `tests/browser.cjs`: **9/9 integration blocks passed** (`0` page errors, `0` off-origin requests).
- Extended Chrome profiling suite (`perf_measure_final.mjs`): **Passed** (`0` page errors, `0` long tasks, verified Eco/Balanced/Perf profiles, reduced motion 0 FPS, dev monitor toggle, and 10-cycle GPU/GC stability).

---

## 5. Files Modified / Added

- Added [src/lib/spatial/performance.ts](../src/lib/spatial/performance.ts) — Performance profiles, DPR resolution, `lowPowerMode` migration, `AutoTierController` hysteresis, and external `perfTelemetryStore`.
- Added [src/components/three/RenderScheduler.tsx](../src/components/three/RenderScheduler.tsx) — Centralized demand-rendering loop, idle backoff, pause/hidden/static 0-FPS shutdown, and opt-in detailed telemetry.
- Added [src/components/workspace/PerfMonitor.tsx](../src/components/workspace/PerfMonitor.tsx) — Lightweight developer-only performance overlay (disabled by default).
- Updated [src/components/three/UniverseCanvas.tsx](../src/components/three/UniverseCanvas.tsx) — Switched to `frameloop="demand"`, wired `RenderScheduler` & quality profiles, memoized canvas, cached `LabelProjectionSync`.
- Updated [src/components/three/CameraRig.tsx](../src/components/three/CameraRig.tsx) — Direct `OrbitControls` integration with suppressed idle-orbit wakeup, clamped time deltas, and damping-settle notifications.
- Updated [src/components/three/BlackHoleCore.tsx](../src/components/three/BlackHoleCore.tsx) — `24×24` bounding sphere, `inversesqrt` raymarch step optimization, profile-adaptive steps & FBM octaves, material disposal.
- Updated [src/components/three/CosmicDustField.tsx](../src/components/three/CosmicDustField.tsx) — Lazy Galaxy VRAM allocation/disposal, profile-scaled particle budgets, Eco 3-octave nebula FBM, explicit resource disposal.
- Updated [src/components/three/NoteConstellations.tsx](../src/components/three/NoteConstellations.tsx) — Settled-layout fast paths, 1-star pulse fast path, angle-threshold billboard updates, batched ghost `InstancedMesh` + `lineSegments`, full resource disposal.
- Updated [src/context/OrbitContext.tsx](../src/context/OrbitContext.tsx) & [src/components/editor/NoteDrawer.tsx](../src/components/editor/NoteDrawer.tsx) — Isolated `EditorDraftContext`, external `FrameRate` store, adaptive vault polling, preference migration.
- Updated [src/components/workspace/CustomizePanel.tsx](../src/components/workspace/CustomizePanel.tsx) & [src/components/workspace/OrbitWorkspace.tsx](../src/components/workspace/OrbitWorkspace.tsx) — Performance profile selector, opt-in dev monitor toggle, dynamic modal imports.
- Updated [src/types/orbit.ts](../src/types/orbit.ts), [src/lib/vault/repository.ts](../src/lib/vault/repository.ts), [src/lib/vault/filesystem.ts](../src/lib/vault/filesystem.ts), and [tests/vault.test.mjs](../tests/vault.test.mjs).

---

## 6. Recommended Settings for Daily MacBook Use

- **Everyday plugged-in or mixed use:** **Balanced** (default) — 60 FPS drag/zoom, 12 FPS idle Black Hole/Galaxy, 0 FPS in Graph or when paused.
- **Long battery-powered study/writing sessions:** **Eco** (or press **Pause** when focusing on reading/writing notes) — `0.85×` DPR, 64 raymarch steps, 30 FPS drag, 10 FPS idle, `0 FPS` when paused or in Full-Width Reader.
- **Automatic adaptation:** **Auto** — automatically steps down to Eco on sustained slow frames, low battery (where browser-supported), or macOS Reduce Motion.
- **Production vs. Development:** Always run the **production build** (`npm run build && npm run start`) for daily use; `next dev` runs continuous file watchers and unminified React dev checks that consume significantly more CPU and RAM.

---

## 7. Running the Optimized Production Build

```sh
cd /Users/bunvathana/projects/orbit
NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 NEXT_TELEMETRY_DISABLED=1 npm run build
ORBIT_VAULT_PATH=/path/to/your/vault \
ORBIT_DATA_DIR="$HOME/.orbit-local" \
ORBIT_ALLOW_WRITES=0 \
NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 \
NEXT_TELEMETRY_DISABLED=1 \
npm run start
```

Open `http://127.0.0.1:3000`. (Keep `ORBIT_ALLOW_WRITES=0` until you explicitly intend to enable writes on a backed-up vault.)

---

## 8. Remaining Limitations

- **Hardware telemetry:** Direct MacBook SoC temperature, GPU watt draw, and macOS Activity Monitor energy impact were not directly measured inside this automated environment and are recorded as `UNVERIFIED`.
- **Combined edit + map-switch heap growth (Resolved in Task 28):** A 100-cycle combined Edit + Search + Map-Switch audit (`101` synthetic notes) initially reproduced `11.14 → 18.37 MiB` heap growth (while WebGL geometries `6–11`, textures `1`, DOM nodes `603`, listeners `398`, and timers `1` stayed flat) caused by a pre-existing `OrbitProvider` `useCallback` shared-scope closure chain retaining prior `VaultIndex` objects. Task 28 replaced those closures with module-level stable action wrappers (`createStableOrbitActions`), reducing 36-cycle retained `VaultIndex` objects from `39 → 4` (`0` prior cycles) and flattening 100-cycle post-idle heap to `10.45 → 12.01 MiB` (cycles `48 → 96` `+0.28 MiB`, JIT/browser metadata only). See [QA](QA.md#task-28-memory-leak-resolution--extended-reliability--2-january-2027).
- **Full-vault note payloads:** `FilesystemRepository.snapshot()` still transfers note bodies on initial load and when a file changes on disk so local search, WikiLinks, and backlinks remain instant and synchronous in the browser; unchanged polls already return `{ notes: undefined }`.
- **GL context attributes:** Changing `antialias` / `powerPreference` on an already-mounted WebGL2 canvas only takes effect on page reload (standard WebGL limitation), whereas DPR, FPS caps, shader step budgets, and particle counts apply immediately when switching profiles.

---

## 9. Restoring Previous Behavior

- **In the UI:** Open **View & graphics** and select **Local AI** (0 FPS idle, lowest unified memory footprint for concurrent local LLMs), **Eco**, **Balanced** (default), **Perf**, or **Auto**. See [Local AI Coexistence & Apple Silicon Performance](LOCAL-AI-PERFORMANCE.md) for the Local AI profile, 300-cycle stability results, and 100-transition GPU disposal audit.
- **Full codebase restore:** Verified byte-for-byte backups are preserved at `../orbit-backups/orbit-pre-perf-opt-20270101-181755` and `../orbit-backups/orbit-pre-local-ai-20270102-161637`.
