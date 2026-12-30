# Orbit Phase 3.5 · 30 December 2026

**Ready for testing only.** Run locally with the disk demo. The map, inspector and editor share the Markdown index. The server, parser, autosave delays, version checks, recovery and manual agent workflow remain intact. [Native concurrent editing still risks data loss](KNOWN-LIMITATIONS.md).

[Final walkthrough](visual-review/verified/orbit-phase3.5-walkthrough.mp4) · [All new screenshots](visual-review/verified/) · [Frame measurements](visual-review/verified/phase35-metrics.json) · [File and layout benchmark](visual-review/verified/benchmark.txt)

## What changed

The first fresh captures reproduced the [handoff views](visual-review/after/). The navigator covered part of Projects, the spiral extended below the controls, and the focused graph compressed neighbors into a narrow band.

| View | Before | Verified result |
| --- | --- | --- |
| Black Hole | [1440](visual-review/before/before-01-black-hole-1440x900.png) · [1280](visual-review/before/before-05-black-hole-1280x800.png) | [1440](visual-review/verified/after-01-black-hole-1440x900.png) · [1280](visual-review/verified/after-05-black-hole-1280x800.png) · Curved rays, animated fine streaks, warm asymmetric disc and six visible folder labels. |
| Galaxy | [1440](visual-review/before/before-02-galaxy-1440x900.png) · [1280](visual-review/before/before-06-galaxy-1280x800.png) | [1440](visual-review/verified/after-02-galaxy-1440x900.png) · [1280](visual-review/verified/after-06-galaxy-1280x800.png) · Wider framing and aligned winding directions for the dust and stars. Decorative particles have no hit targets. |
| Graph | [1440](visual-review/before/before-03-graph-overview-1440x900.png) · [1280](visual-review/before/before-07-graph-1280x800.png) | [1440](visual-review/verified/after-03-graph-overview-1440x900.png) · [1280](visual-review/verified/after-07-graph-1280x800.png) · Real links, slimmer selection rings and optional dashed orbit guides. |
| NovaChat | [Old focus](visual-review/before/before-04-graph-novachat-focused-1440x900.png) | [Two orbits](visual-review/verified/after-04-graph-novachat-focused-1440x900.png) · Higher viewpoint separates direct and indirect neighbors. Focus hides lines outside the neighborhood. |
| 390 × 844 | [Old narrow layout](visual-review/before/before-08-narrow-390x844.png) | [List](visual-review/verified/after-08-narrow-390x844.png) · A narrow window opens in the searchable list. The original baseline was resized with its navigator open. |

![Black Hole in the isolated disk demo](visual-review/verified/after-01-black-hole-1440x900.png)

In the two default Black Hole captures, the warm disc spanned about 70% and 75% of the width beyond the 238 px navigator. The widest uninterrupted black run measured about 23% of viewport height in both. These pixel estimates use a warm-color threshold near the midline and RGB channels below 2 for the shadow.

Paused views include [Close](visual-review/verified/after-09-black-hole-closeup.png), [Overhead](visual-review/verified/after-10-black-hole-overhead.png), [Edge-on](visual-review/verified/after-11-black-hole-edge-on.png) and [Galaxy edge-on](visual-review/verified/after-12-galaxy-edge-on.png). The shader approximates light bending for navigation. Physical accuracy was not evaluated.

I inspected [Solar System and Saturn](https://solarsystemsimulator.com/), [Black Hole](https://solarsystemsimulator.com/black-hole-simulator), [Galaxies](https://solarsystemsimulator.com/galaxy-simulator) and [Universe](https://solarsystemsimulator.com/universe-simulator) in a separate WebGL 2 Chrome profile. The app loads no assets from those sites.

## Verification

- [Selecting NovaChat](visual-review/verified/after-13a-novachat-selected-inspector.png) opened its inspector without changing the rendered camera. Focus changed the matrices. After [WebSockets](visual-review/verified/after-13b-websockets-focused.png), [Back](visual-review/verified/after-13c-back-restored-novachat.png) restored focused NovaChat. The capture script compared the note mesh model-view and projection matrices within 0.00001 per element.
- Both the [original recording](visual-review/orbit-phase3.5-walkthrough.mp4) and final walkthrough decoded completely. Each has 164 H.264 frames at 1920 × 1200, 16 fps, 10.25 s. Sampled frames show drag, zoom, all three modes, preview, Focus, WebSockets, Back and the Markdown reader. These videos use sequential captures played at a fixed rate. Use the separate benchmark for frame pacing.
- All 22 Node tests passed, including the new 64-neighbor hub test, duplicate titles, cycles, path isolation, interrupted writes, Markdown preservation and recovery. Type checking, lint, production build and benchmark passed. Next warned about deprecated `next lint` and Node reported TypeScript module detection.
- A temporary copy of [the browser test](../tests/browser.cjs) used the seeded disk demo, a unique project name and adjusted counts. It passed English and Khmer search, discard, links and backlinks, inert HTML, all three manual handoffs with clipboard stubs, delayed saves, undo, external edits, two-tab conflict copies, rename, exit rescue, recovery and restart. The same temporary demo reopened read-only. The performance script also checked NovaChat autosave on disk and after reload.
- Direct star click and double-click, drag without opening the editor, wheel movement, selection across mode changes, reader, H and Escape passed. With WebGL 2 disabled in a browser stub, the list, search and reader worked. Paused and reduced-motion captures stayed identical over 500 ms while ordinary motion changed. See [first orbit](visual-review/verified/direct.png), [mobile editor](visual-review/verified/mobile-editor.png) and [mobile inspector](visual-review/verified/mobile-galaxy.png).

## Performance on this Mac

Apple M1 Pro, 10 CPU cores, 32 GiB, macOS 26.5.2, Node 24.19.0, Next 15.5.31 and Chrome 159.0.8154.113. The Orbit canvas reported `ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)`. Chrome's GPU device report independently identified Apple Metal. The benchmark rejects a missing or software renderer.

At 1440 × 900 CSS pixels and browser DPR 2, Galaxy and Graph drew at 2520 × 1575. The [first run](visual-review/verified/initial-metrics.json) used that resolution for Black Hole too and averaged 47.0–49.0 fps. The final Black Hole buffer uses 1944 × 1215 (DPR 1.35). Text and controls stay at browser resolution. Eco retains DPR 1.

Each row covers one active sample after camera reset. Chrome received two drags, two wheel sequences and a NovaChat selection via the navigator. FPS uses total animation callback intervals divided by elapsed time. Missed slots estimate gaps relative to 60 Hz by rounding each interval to the nearest refresh count and subtracting one. All positive intervals count. Selection measures a programmatic click through two animation callbacks and checks the inspector. The 12 short headless samples all averaged 60.0 fps. No callback exceeded 16.8 ms. The samples exclude dataset changes and transitions. They cannot measure physical display presentation or end-to-end input latency.

| Notes | Mode | Intervals | FPS | Median ms | p95 ms | Missed slots | Selection ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 22 | Black hole | 138 | 60.0 | 16.7 | 16.8 | 0 | 28.1 |
| 22 | Galaxy | 137 | 60.0 | 16.7 | 16.8 | 0 | 33.4 |
| 22 | Graph | 137 | 60.0 | 16.7 | 16.7 | 0 | 34.5 |
| 1,000 | Black hole | 136 | 60.0 | 16.7 | 16.7 | 0 | 32.5 |
| 1,000 | Galaxy | 136 | 60.0 | 16.7 | 16.7 | 0 | 31.8 |
| 1,000 | Graph | 138 | 60.0 | 16.7 | 16.7 | 0 | 32.1 |
| 5,000 | Black hole | 137 | 60.0 | 16.7 | 16.8 | 0 | 33.2 |
| 5,000 | Galaxy | 138 | 60.0 | 16.7 | 16.7 | 0 | 33.0 |
| 5,000 | Graph | 139 | 60.0 | 16.7 | 16.8 | 0 | 35.5 |
| 10,000 | Black hole | 134 | 60.0 | 16.7 | 16.7 | 0 | 33.7 |
| 10,000 | Galaxy | 138 | 60.0 | 16.7 | 16.7 | 0 | 34.0 |
| 10,000 | Graph | 138 | 60.0 | 16.7 | 16.8 | 0 | 39.7 |

The same canvas and live WebGL context survived 15 mode switches after warm-up. After warm-up, creation minus deletion counts stayed at 51 buffers, 5 textures and 13 programs. List view, the full-width reader and a simulated hidden document each issued zero draw calls over 450 ms. These short checks cannot rule out slow leaks.

The [earlier Graph layout](PERFORMANCE.md) took 233.93 ms for 10,000 notes. With the spatial grid and cached overview, a fresh layout here took **41.04 ms**. At 10,000 notes and 19,994 links the file scan took 358.35 ms, indexing 213.51 ms, and search 4.15 ms median. The browser scale buttons use synthetic notes in memory. Clicking the 10k button through two animation callbacks took 228.4 ms, including dataset generation and UI work. Expect a brief pause on large changes. A separate repeated Graph call on the same arrays returned the cached result in 0.006 ms.

## Files touched in this continuation

- `src/components/three/` — BlackHoleCore, CameraRig, CosmicDustField, NoteConstellations and UniverseCanvas.
- `src/components/workspace/` — MapHud and Sidebar. The mobile sheet now scrolls so its title and controls stay readable. The last change affected only widths below 640 px. I reran mobile checks and the build after the desktop measurements.
- `src/lib/spatial/layouts.ts`, `tests/vault.test.mjs`, `handoff-scripts/capture_phase35_after.mjs` and `handoff-scripts/measure_and_record_phase35.mjs`.
- This report and `docs/visual-review/verified/`. Earlier evidence remains in its original directories.

## Reproduce locally

Run from a clean source copy with installed dependencies and no active Next environment files. Stop dev before building. Both scripts start their own loopback production server, create temporary state and require the 22-note disk demo. Use fresh output folders for every run.

```sh
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
trial="$(mktemp -d)"
export ORBIT_DATA_DIR="$trial/state" NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
node handoff-scripts/capture_phase35_after.mjs "$trial/screens"
node handoff-scripts/measure_and_record_phase35.mjs "$trial/performance"
npm start
```

Open [Orbit on loopback](http://127.0.0.1:3000). Check **Disk demo** and 22 notes. The scripts use installed Google Chrome and Homebrew FFmpeg.

## Scope and remaining risk

All 80 tracked files in `../orbit-backups/orbit-pre-phase3.5-20261230-1006` matched commit `a4e69e6`. The verified continuation backup is `../orbit-backups/orbit-continuation-20261230-131319` (119 files including untracked work and evidence). Both original backup directories, all eight baseline PNGs, the 15 previous after PNGs and the original video were preserved.

No personal vault, deployment, Git push, live AI service or real clipboard. No native Obsidian retest, hardware touch or pinch, Safari, VoiceOver, 120 Hz presentation, sustained thermal run or power-loss test. Use one editor per file. Another app's unsaved text is invisible to disk checks. Browser exit rescue remains best effort.
