# Phase 3 performance · 30 December 2026

Apple M1 Pro, macOS 26.5.2 (Darwin 25.5.0), Node 24.19.0, Next.js 15.5.31. All data came from synthetic Markdown in temporary directories. Results describe this Mac and workload.

## Files and index

Run `npm run benchmark`. Each size starts a fresh repository in the same Node process. Files have just been written, so the OS file cache is warm. Scan includes reading, decoding and hashing. The unchanged poll still walks the folders. Index timing includes Markdown parsing, link resolution, search fields and graph construction. The search test cycles through seven terms, skips seven warm-ups and measures 105 queries returning at most 25 matches. Milliseconds throughout. The tables show the final run.

| Notes | Links | First scan | Index | Unchanged poll | Median search | Search p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 194 | 7.42 | 18.82 | 1.38 | 0.04 | 0.06 |
| 1,000 | 1,994 | 36.08 | 23.14 | 6.86 | 0.21 | 0.35 |
| 5,000 | 9,994 | 175.04 | 119.34 | 28.83 | 1.33 | 2.12 |
| 10,000 | 19,994 | 343.43 | 213.39 | 58.99 | 3.73 | 5.05 |

| Notes | Black hole ms | Galaxy ms | Graph ms | Node heap MiB | Node RSS MiB |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 0.53 | 0.30 | 7.89 | 10.0 | 101.8 |
| 1,000 | 0.71 | 0.59 | 27.51 | 15.4 | 137.6 |
| 5,000 | 2.73 | 2.04 | 100.98 | 39.2 | 264.7 |
| 10,000 | 5.30 | 5.55 | 233.93 | 68.8 | 307.3 |

A prior 10,000-note run measured 359.87 ms for the scan, 230.78 ms for indexing, 6.32 ms search p95 and 170.64 ms for Graph. Treat the spread as run-to-run variability.

Layout is one CPU computation per mode. Memory was sampled after forced garbage collection. These figures exclude browser rendering and HTTP transfer. Structural changes can block the main thread during Graph layout. Ordinary prose changes reuse layout inputs. Large vaults still pay for a full snapshot on changes. The list now mounts 100 rows at a time and searches all visible notes.

## Browser rendering

Production Next.js with headless Chrome 159.0.8154.113, ANGLE Metal on the M1 Pro. Viewport 1440×900 CSS pixels with device scale 2. Orbit caps canvas DPR at 1.75. One fresh process per size, a real read-only test folder and six synthetic folders. Drag and wheel at mode changes, then allow 1.3 seconds for motion before measuring about 3.7 seconds. Values below count WebGL clear calls per second as a frame proxy. Browser animation callbacks yielded the same rates. These measurements exclude initial loading, layout delays and transition stalls. They do not measure frames presented on a physical display.

| Notes | Black hole | Galaxy | Graph | JS heap after Graph MiB | List draw calls in 1.5 s |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 59.9 | 60.0 | 59.9 | 10.35 | 0 |
| 1,000 | 59.9 | 60.0 | 59.9 | 14.19 | 0 |
| 5,000 | 59.9 | 60.0 | 59.9 | 31.69 | 0 |
| 10,000 | 59.9 | 60.0 | 59.9 | 53.37 | 0 |

The original 22-note demo issued 1,198 WebGL draws in 1.5 seconds behind List view. The revised build issued zero. The original demo's live buffer counter rose from 61 to 86 over six mode changes. After cleanup, the repeated Black hole samples at switches 6, 9 and 12 were all 69. The first visits to new modes still allocate resources.

## Sustained run

[61 measurements](phase-3-samples.csv) over **631 seconds**, 5,000 real test files, 60 switches cycling through all three modes. This run used the initial Phase 3 rendering fixes. The later camera framing, pause damping and small-vault unresolved lines were checked in shorter passes. Other QA processes ran concurrently.

- Each sample followed a short drag and zoom, a 1.3 s settling interval and an approximately 8.7 s measurement window. The `fps` column counts animation callbacks. It ranged from 59.9 to 60.0. Draw counts confirm WebGL activity. No lost context or page error was observed.
- Instrumented WebGL2 creations minus deletions stayed at **69 buffers and 5 textures**. The separate list check recorded zero draws. JavaScript heap after forced collection grew from 28.26 to 30.67 MiB, peaking at 30.69. From switch 6 to 60 it grew by 0.77 MiB. DOM node counts settled around 1,074–1,076. This bounds observed growth for this test. It cannot exclude a slower leak.
- Chrome’s GPU process resident memory ranged from 110 to 138 MiB and ended at 112. Cumulative GPU-process CPU time increased by 111.47 seconds between the first and last readings. This is process CPU time. Hardware GPU utilization, dedicated GPU allocations, energy use, frame-time percentiles and thermal throttling were not measured.

The CSV records sample number, mode, elapsed seconds, resource counts, draw calls, animation callbacks per second, collected JS heap in MiB, DOM nodes, GPU-process RSS in MiB and cumulative GPU-process CPU seconds. The automated benchmark covers the first two tables. Browser figures came from a separate Playwright measurement harness.

## Dense interaction baseline · 1 January 2027

After the production build, use the [QA](QA.md) Playwright environment and run
`node tests/browser.cjs --interactions` with NODE_PATH set to the temporary tools directory's node_modules.
On the same M1 Pro, each size starts a fresh read-only server and Chrome at 1440×900.
The fixture grows in stages, with 80% in Projects, ten links per note and 800 bilingual
lines in every fiftieth note. Search spans navigation through the visible result for
the last title. Switches include automation, selected tab and two animation frames,
with 400 ms between samples. Heap is collected JS memory before switching and after
nine switches. Graph CPU time is a separate Node layout. Polls include local HTTP
and response body reads. The changed poll follows an append to one synthetic file.
Times are single observations in ms and can vary with load.

| Notes | Search | Max Galaxy / Graph / Black hole | Graph visits | Heap MiB | Graph CPU | Same / changed poll | Changed bytes |
| ---: | ---: | --- | --- | --- | ---: | --- | ---: |
| 100 | 213 | 113 / 82 / 66 | 82 / 65 / 65 | 8.6 → 10.1 | 20 | 6 / 7 | 102591 |
| 1000 | 342 | 119 / 116 / 66 | 116 / 66 / 65 | 15.9 → 17.6 | 22 | 9 / 15 | 1036580 |
| 5000 | 1024 | 117 / 135 / 80 | 135 / 69 / 84 | 48.9 → 51.0 | 44 | 30 / 51 | 5239942 |
| 10000 | 1064 | 145 / 241 / 108 | 241 / 107 / 106 | 89.5 → 92.7 | 89 | 59 / 99 | 10494184 |

### Flat edge buffer rerun · 1 January 2027

The overview now stores spring endpoints in one typed array. Same dense workload and units as above.

| Notes | Search | Max Galaxy / Graph / Black hole | Graph visits | Heap MiB | Graph CPU | Same / changed poll | Changed bytes |
| ---: | ---: | --- | --- | --- | ---: | --- | ---: |
| 100 | 234 | 107 / 82 / 66 | 82 / 65 / 64 | 8.6 → 10.1 | 19 | 5 / 6 | 102591 |
| 1000 | 304 | 111 / 99 / 65 | 99 / 67 / 66 | 15.9 → 17.6 | 19 | 8 / 14 | 1036580 |
| 5000 | 1054 | 114 / 134 / 79 | 134 / 71 / 88 | 48.7 → 51.0 | 35 | 28 / 51 | 5239942 |
| 10000 | 1085 | 131 / 223 / 143 | 223 / 124 / 106 | 89.5 → 92.7 | 79 | 49 / 93 | 10494184 |

At 10,000 notes the dense first Graph visit fell from 241 to 223 ms.
An independent comparison used ten links per note, fixed degree 20, fresh note arrays
and alternating implementation order. After two warmups the median of 11 runs fell
from 29.17 to 23.61 ms. All layout outputs matched exactly across all four sizes.
The standard sparser 10,000-note benchmark gave a slower single Graph sample
(43.65 → 68.14 ms). Search and cached switches also varied. The measured benefit
is specific to computing dense layouts. Changed polls still send the whole snapshot.
