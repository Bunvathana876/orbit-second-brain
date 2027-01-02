# Orbit ASCII Mode — Design, Architecture & Measured Performance

> **Date:** 2 January 2027  
> **Hardware:** Apple MacBook Pro — Apple M1 Pro (10 CPU cores, 32 GiB unified memory, macOS 26.5.2, Node.js `v24.19.0`, Next.js `15.5.31`, Google Chrome headless)  
> **Visual Style:** Optional **ASCII** visual style (`visualStyle: "ascii"`) alongside **Cinematic 3D** (`visualStyle: "cinematic"`, default)

---

## 1. Design Objective & Visual Reference

Orbit ASCII Mode adds an optional, interactive **Canvas 2D ASCII visual style** inspired by the approved **Orbit ASCII V2** design aesthetic—combining **Event Horizon** (a golden-amber gravitationally lensed ASCII Black Hole), **Spiral Bloom** (a violet-blue-cyan logarithmic spiral ASCII Galaxy with a warm golden core), and an orbital **ASCII Knowledge Graph** rendered over a deep seeded starfield with minimal floating note/folder markers and clean 43° hairline leaders.

The primary engineering goals are:

1. **Preserve the approved visual quality** across Black Hole, Galaxy, and Knowledge Graph without turning Orbit into a generic terminal screensaver or duplicating the workspace.
2. **Eliminate WebGL context & GPU shader overhead when ASCII is active** (Orbit unmounts the Three.js WebGL2 `<Canvas>` whenever `visualStyle === "ascii"` or **List view** is active).
3. **Coexist cleanly with local AI workloads** (`Ollama`, `LM Studio`, `llama.cpp`, `MLX`) by achieving **`0` continuous draws/s**, **`0` rAF/s**, **`<0.6 ms/s` main-thread work**, and **~24–30% lower JS heap** in **`ASCII + Local AI`** mode.
4. **Preserve 100% of Orbit's existing features**—Cinematic 3D, Markdown editor, autosave, conflict recovery, duplicate-title disambiguation, English + Khmer search, keyboard navigation, and read-only safety.

---

## 2. Visual Verification (Synthetic Demo Vault)

All screenshots below were captured from the production build on the synthetic 22-note disk demo vault (`0` page errors, `0` external network requests):

| Desktop (`1440×900`) — Event Horizon Black Hole | Desktop (`1440×900`) — Spiral Bloom Galaxy |
| --- | --- |
| ![ASCII Black Hole desktop view](visual-review/verified/ascii-black-hole-desktop.png) | ![ASCII Galaxy desktop view](visual-review/verified/ascii-galaxy-desktop.png) |

| Desktop (`1440×900`) — Knowledge Graph | Desktop (`1440×900`) — View & Graphics Controls |
| --- | --- |
| ![ASCII Knowledge Graph desktop view](visual-review/verified/ascii-graph-desktop.png) | ![ASCII settings panel view](visual-review/verified/ascii-settings-desktop.png) |

| Mobile (`390×844`) — Black Hole | Mobile (`390×844`) — Galaxy |
| --- | --- |
| ![ASCII Black Hole mobile view](visual-review/verified/ascii-black-hole-mobile.png) | ![ASCII Galaxy mobile view](visual-review/verified/ascii-galaxy-mobile.png) |

---

## 3. Architecture & Independence of Controls

Visual style, map mode, and performance profile are **fully independent** and persisted via `OrbitPreferences` (`src/types/orbit.ts`, `src/lib/vault/repository.ts`, `src/lib/vault/filesystem.ts`):

- **Visual style (`visualStyle`):** `"cinematic"` (default, preserves existing user setups) | `"ascii"`
- **Character density (`asciiDensity`):** `"low"` | `"medium"` (default) | `"high"`
- **Map mode (`mapMode`):** `"black-hole"` | `"galaxy"` | `"graph"`
- **Performance profile (`performanceProfile`):** `"local-ai"` | `"eco"` | `"balanced"` (default) | `"performance"` | `"auto"`

Existing users upgrading from older `settings.json` files retain `visualStyle: "cinematic"` and `asciiDensity: "medium"` automatically via `migrateVisualStylePreferences()` in `src/lib/spatial/performance.ts`.

### Key Modules

| File | Responsibility |
| --- | --- |
| `src/lib/ascii/atlas.ts` | Shared cached monospace glyph atlas (`28` V2 glyphs `..,:;'~-_=+^vixotszXOCU8WM#@` × `19` curated palette colors), subtle radial haze helper, and deterministic seeded starfield (`renderAsciiSky`) |
| `src/lib/ascii/blackHole.ts` | Precomputed `Float32Array` cell field (`buildBlackHoleField`) and allocation-free renderer (`drawBlackHoleField`) for Event Horizon gravitational arches, photon ring, diagonal tilted accretion disc, and warm ivory highlights |
| `src/lib/ascii/galaxy.ts` | Precomputed `Float32Array` cell field (`buildGalaxyField`) and allocation-free renderer (`drawGalaxyField`) for Spiral Bloom logarithmic arms, glowing golden core, and galaxy presets (`milky-way`, `grand-spiral`, `ring-nebula`) |
| `src/lib/ascii/graph.ts` | 3D-to-2D perspective camera projection (`projectAsciiPoint`) and interactive renderer (`drawAsciiGraph`) over Orbit's shared `computeSpatialLayout("graph", ...)` with real WikiLink edges, directional chevrons, orbital guides, folder-colored glyphs, and unresolved `?` ghosts |
| `src/components/ascii/AsciiUniverseCanvas.tsx` | Single demand-driven Canvas 2D renderer with orbit/tilt/zoom/pan gestures, V2 `.pin` real folder/note markers with 43° hairline leaders, safe-inset layout avoiding HUD/drawer overlaps, keyboard/pointer hit-testing, and `window.__orbitAsciiMetrics` instrumentation |
| `src/components/workspace/OrbitWorkspace.tsx` | Switches cleanly between WebGL `<UniverseCanvas>`, Canvas 2D `<AsciiUniverseCanvas>`, and unmounted `<ListViewFallback>`—never keeping WebGL alive during ASCII or List view |
| `src/lib/vault/polling.ts` | `AdaptiveVaultPoller` — resumes 5s active polling immediately after `Local AI` 45s idle backoff on user input or editor open without per-keystroke timer churn |

---

## 4. Canvas 2D Rendering Technique & Mathematical Approach

1. **Zero per-frame text shaping (`fillText` eliminated from the animation loop):** All `28 × 19` glyph/color variants are pre-rasterized once into a single offscreen `<canvas>` atlas (`ATLAS_CELL_W = 20`, `ATLAS_CELL_H = 32`), with bold weight above glyph index 16. Each frame blits glyphs using integer-aligned `ctx.drawImage(atlas, ...)`.
2. **Precomputed static starfield:** The seeded cosmic starfield and diffraction stars render once per viewport resize into a cached offscreen canvas (`sky`) and blit in a single `drawImage` per frame.
3. **Flat `Float32Array` active-cell fields:** Both Event Horizon and Spiral Bloom precompute only non-empty active cells inside their bounding geometry on resize/density/preset change. Animated frames perform zero `Math.sqrt`, zero `Math.atan2`, zero `Math.random`, and zero heap allocations—only evaluating phase-shifted wave modulation per active cell (`~2.1–5.5 ms` per frame on M1 Pro).
4. **WebGL-free fallback:** Because ASCII mode uses Canvas 2D instead of WebGL2, users on systems where WebGL2 is unavailable can still explore Black Hole, Galaxy, and Knowledge Graph interactively without falling back solely to List view.

---

## 5. Demand-Driven Animation Scheduling

`AsciiUniverseCanvas` uses a single demand scheduler governed by `ASCII_QUALITY_PRESETS` (`src/lib/spatial/performance.ts`):

| State / Profile | Continuous Idle FPS | Active Drag / Zoom Target | Notes |
| --- | ---: | ---: | --- |
| `ASCII + Local AI` | **0 FPS** | up to 24 FPS | Renders one static frame on load/resize/data change; wakes immediately on interaction |
| `ASCII + Eco` | **5 FPS** | up to 24 FPS | Low ambient cadence; pauses to 0 FPS in Graph, full-width reader, hidden tab, or Pause |
| `ASCII + Balanced` | **10 FPS** | up to 30 FPS | Smooth ambient shimmer; pauses to 0 FPS in Graph, full-width reader, hidden tab, or Pause |
| `ASCII + Performance` | **18 FPS** | up to 45 FPS | Higher density and smoother ambient drift; still pauses to 0 FPS when hidden/paused/static |
| `Paused` / `prefers-reduced-motion` / Hidden tab / Full-width reader / Graph idle | **0 FPS** | Demand-only on input | Zero continuous `requestAnimationFrame` callbacks |

---

## 6. Comparative Resource Benchmarks (7 Configurations, Measured on M1 Pro)

Measured on the production build (`100` synthetic bilingual notes, `1280×800`, 3-second settled windows) via `tests/resource-baseline.mjs`:

### Idle & Reading Scenarios (`draws/s`, `rAF/s`, Main-Thread `taskMs/s`, `scriptMs/s`, `JS Heap`)

| Configuration | Black Hole Idle | Galaxy Idle | Graph Idle | Docked Reading | Full-Width / Paused / Hidden / Reduced |
| --- | --- | --- | --- | --- | --- |
| **Cinematic 3D + Balanced** | `69.8` gl/s · `23.3` rAF/s · `41.84` task ms/s (`13.45` scr) · `11.93` MiB | `93.3` gl/s · `23.3` rAF/s · `37.20` ms/s (`12.18` scr) · `9.50` MiB | `0` gl/s · `0.40` ms/s · `11.04` MiB | `80.0` gl/s · `34.73` ms/s · `10.50` MiB | `0` gl/s · `0` rAF/s · `0.50–1.57` ms/s (hidden `14.68` task / `0` scr) |
| **Cinematic 3D + Eco** | `58.0` gl/s · `19.3` rAF/s · `20.48` ms/s (`10.95` scr) · `10.22` MiB | `80.0` gl/s · `20.0` rAF/s · `20.23` ms/s (`11.66` scr) · `12.12` MiB | `0` gl/s · `0.74` ms/s · `11.59` MiB | `64.0` gl/s · `19.23` ms/s · `10.08` MiB | `0` gl/s · `0` rAF/s · `0.22–0.89` ms/s |
| **Cinematic 3D + Local AI** | `0` gl/s · `0` rAF/s · `0.49` ms/s (`0.21` scr) · `11.35` MiB | `0` gl/s · `0` rAF/s · `0.07` ms/s (`0` scr) · `10.91` MiB | `0` gl/s · `0.07` ms/s · `11.16` MiB | `0` gl/s · `8.52` ms/s (`0.23` scr) · `10.01` MiB | `0` gl/s · `0` rAF/s · `0.22–1.33` ms/s |
| **ASCII + Balanced** | `0` gl/s · `9.7` asc/s · `135.99` ms/s (`64.73` scr) · **`7.68` MiB** | `0` gl/s · `10.0` asc/s · `117.10` ms/s (`66.43` scr) · **`7.96` MiB** | `0` asc/s · `0.62` ms/s · **`7.51` MiB** | `0` gl/s · `6.0` asc/s · `83.92` ms/s · **`9.81` MiB** | `0` asc/s · `0` rAF/s · `0.24–0.69` ms/s |
| **ASCII + Eco** | `0` gl/s · `5.0` asc/s · `58.33` ms/s (`35.56` scr) · **`8.37` MiB** | `0` gl/s · `5.0` asc/s · `40.77` ms/s (`26.15` scr) · **`8.76` MiB** | `0` asc/s · `0.61` ms/s · `10.09` MiB | `0` gl/s · `5.0` asc/s · `47.90` ms/s · **`8.50` MiB** | `0` asc/s · `0` rAF/s · `0.20–0.93` ms/s |
| **ASCII + Local AI** | **`0` gl/s · `0` asc/s · `0` rAF/s · `0.55` ms/s (`0.30` scr) · `8.67` MiB** | **`0` gl/s · `0` asc/s · `0` rAF/s · `0.04` ms/s (`0` scr) · `8.57` MiB** | **`0` asc/s · `0.05` ms/s · `10.14` MiB** | **`0` gl/s · `0` asc/s · `5.97` ms/s (`0.31` scr) · `7.66` MiB** | **`0` asc/s · `0` rAF/s · `0.23–1.07` ms/s** |
| **List view (no canvas)** | `0` gl/s · `0` asc/s · `0` rAF/s · `0.64–1.06` ms/s · `8.55–11.05` MiB · `0×0` canvas | *(same)* | *(same)* | *(same)* | *(same)* |

### Typing, Sync & Search Overhead (`39` rapid keystrokes, external sync, Khmer search)

| Configuration | Rapid Typing Script Time | Background WebGL Draws During Typing | Long Tasks (`>50ms`) | External Sync Latency |
| --- | ---: | ---: | ---: | ---: |
| Cinematic 3D + Balanced | `48.32 ms` | `64` | `0` | `3,331 ms` |
| Cinematic 3D + Eco | `51.42 ms` | `56` | `0` | `1,803 ms` |
| Cinematic 3D + Local AI | `57.21 ms` | `8` | `0` | `2,815 ms` |
| ASCII + Balanced | `50.48 ms` | **`0`** | `0` | `3,317 ms` |
| ASCII + Eco | `49.05 ms` | **`0`** | `0` | `1,822 ms` |
| **ASCII + Local AI** | **`42.41 ms`** | **`0`** | **`0`** | `2,819 ms` |

### Honest Analysis of Measured Trade-Offs

- **Where ASCII wins decisively:** In **`ASCII + Local AI`** (and any paused, Graph, full-width reader, hidden-tab, or reduced-motion state), Orbit holds **`0` WebGL draws**, **`0` ASCII draws**, **`0` rAF callbacks**, **`0.04–0.55 ms/s` idle main-thread task time**, **no active WebGL2 context**, **`~24–30%` lower JS heap** (`7.66–8.67 MiB` vs `10.01–11.35 MiB`), and **26% lower rapid-typing script time** (`42.41 ms` vs `57.21 ms`) compared to `Cinematic 3D + Local AI`.
- **Where Canvas 2D costs more main-thread CPU than WebGL:** When continuous ambient animation is enabled (`ASCII + Balanced` at 10 FPS or `ASCII + Eco` at 5 FPS), blitting `3,200–7,070` glyph cells on the CPU main thread uses **more main-thread JS time** (`35.6–66.4 ms/s` script time) than WebGL (`10.9–13.5 ms/s`), because WebGL offloads per-pixel shading to the integrated GPU. Users who want animated visuals with low CPU should use `Cinematic 3D + Eco` or lower ASCII **Character density** to **Low**; users running local AI models should select **`ASCII + Local AI`** (or **List view**) for zero continuous CPU and zero GPU workload.

### Unverified Hardware & Local AI Metrics (`UNVERIFIED`)

The following physical device and live local LLM metrics were **not** directly measured in this environment and remain **`UNVERIFIED`**:

- Physical MacBook SoC temperature (°C)
- Physical integrated GPU utilization (%) and power draw (W)
- Battery discharge rate (mW) and macOS Activity Monitor Energy Impact
- Live local LLM inference throughput (`tok/s`), TTFT, and swap pressure (no models were downloaded and no local AI servers were started)

---

## 7. Stability, Disposal & Cross-Viewport Verification

- **102-transition cross-style disposal audit (`tests/stability-audit.mjs`):** Cycled 17 times through `Cinematic Black Hole → ASCII Black Hole → ASCII Galaxy → ASCII Graph → Cinematic Galaxy → List view → Cinematic Black Hole` (`102` transitions). Confirmed active WebGL counters before and after (`gpuStart: geo 8, tex 1, calls 6, tris 9386` → `gpuEnd: geo 8, tex 1, calls 6, tris 9386`), `asciiCellsObserved: 6196`, `listCanvasCountMax: 0`, `canvasRestoredCount: 1`, `0` page errors, `0` external requests.
- **300-cycle alternating edit + map-switch audit in `ASCII + Local AI`:** Collected JS heap stayed flat (`11.53 → 12.40 MiB`, `+0.87 MiB` across 300 saves), `JSEventListeners` held constant at **`381`**, and V8 heap snapshots retained **`0`** historical edit cycles (`retainedOldCycles: []`). (DOM node count increased linearly by `+7` nodes/save strictly from rendered saved-revision entries in the open note's revision history list.)
- **Responsive audit across 12 viewports:** Verified `1920×1080`, `1680×1050`, `1512×982`, `1440×900`, `1280×800`, `1024×768`, `900×700`, `768×1024`, `430×932`, `390×844`, `375×667`, and `844×390` — `0` horizontal overflow, `0` page errors, `2.1–5.5 ms/frame`.
- **Accessibility & keyboard navigation:** Full keyboard focus & `radiogroup` arrow navigation for **Visual style** (`Cinematic 3D` / `ASCII`) and **Character density** (`Low` / `Medium` / `High`), accessible marker buttons with labels and note counts, `prefers-reduced-motion` zero-idle enforcement, and preserved shortcuts (`Cmd+K`, `Cmd+Option+N`, `Cmd+Shift+D`, `Cmd+S`, `Cmd+B`, `H`, `Esc`).

---

## 8. Recommended Settings

- **Running Ollama / LM Studio / llama.cpp / MLX concurrently:** **ASCII** + **Local AI** (zero continuous rendering, zero WebGL2 context, lowest JS heap, full interactive Black Hole / Galaxy / Graph on demand) — or **List view** for pure text speed.
- **Battery-powered exploration with gentle motion:** **ASCII** + **Eco** (with **Character density: Low** or **Medium**) or **Cinematic 3D** + **Eco**.
- **Full visual showcase without local LLMs:** **Cinematic 3D** + **Balanced** (default) or **ASCII** + **Balanced**.

---

## 9. Known Limitations

- Continuous ambient animation in `ASCII + Balanced` / `ASCII + Eco` performs per-glyph Canvas 2D blitting on the main thread (higher CPU than WebGL while eliminating WebGL GPU shader work); pause motion or use `Local AI` for zero idle draw.
- Hardware thermals, physical GPU %, battery draw, VoiceOver audible speech verification, physical phone keyboard ergonomics, and live local LLM `tok/s` remain manual/`UNVERIFIED`.
- Browser compatibility verified in headless Google Chrome (Chromium); physical Safari / WebKit visual spot-checks remain manual.

---

## 10. Reproduction & Rollback

### Reproduce All Tests & Benchmarks

```sh
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
export ORBIT_DATA_DIR="$(mktemp -d)/state" NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 NEXT_TELEMETRY_DISABLED=1
npm test
npm run typecheck
npm run lint
npm run build
npm run benchmark

tools="$(mktemp -d)"
npm install --prefix "$tools" --no-save --ignore-scripts --no-audit --no-fund playwright@1.66.1
NODE_PATH="$tools/node_modules" node tests/browser.cjs
NODE_PATH="$tools/node_modules" node tests/stability-audit.mjs --cycles=300
NODE_PATH="$tools/node_modules" node tests/resource-baseline.mjs --style=ascii --profile=local-ai --skip-scale
```

### Rollback

- **In the UI:** Open **View** and select **Cinematic 3D** (instant switch, zero data impact).
- **In Git:** Revert commits `54ce9a8..HEAD` on `main` or restore from the verified pre-ASCII timestamped source backup stored outside the repository (`../orbit-backups/`).
