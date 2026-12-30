# Orbit — Second Brain

Orbit turns a folder of Markdown files into a 3D map you can explore and edit on your Mac. Each note is a star. Follow a `[[WikiLink]]` to a related idea, open the reader, and return to the same spot on the map.

[Watch the 10-second walkthrough](docs/visual-review/verified/orbit-phase3.5-walkthrough.mp4) · [Mac setup](START-HERE.md) · [Phase 3.5 report](docs/3D-REDESIGN.md)

![Black Hole view with six demo folders arranged around a glowing accretion disc](docs/visual-review/verified/after-01-black-hole-1440x900.png)

> [!IMPORTANT]
> **Orbit is ready for testing with disposable data.** Keep your personal vault disconnected. Use one editor per note. Orbit can detect changes saved to disk, but another editor's unsaved changes can still be lost. See [known limitations](docs/KNOWN-LIMITATIONS.md) and [backup and recovery](docs/BACKUP-RECOVERY.md).

## Run the demo

Install Node.js 24 and npm. In a terminal on your Mac, run

```sh
git clone https://github.com/Bunvathana876/orbit-second-brain.git
cd orbit-second-brain
npm ci
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
ORBIT_DATA_DIR="$(mktemp -d)/state" npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) or the loopback address printed by Next.js. Confirm **Disk demo** and **22 notes**. The sample includes English and Khmer notes connected by 38 links. Stop the server with Ctrl+C.

The command above creates a fresh demo each time. To keep demo edits between sessions, use `npm run dev` without vault overrides. Orbit then stores the demo in `~/.orbit-local/demo/`. A separately configured folder opens read-only by default. See [Obsidian setup](docs/OBSIDIAN-SETUP.md) for testing with a copy.

## Explore the three views

**Black Hole** groups notes by folder around an animated accretion disc. Open **View** to try Tilted, Edge-on, Overhead or Close. Drag to orbit, scroll to zoom and Shift-drag to pan.

| Galaxy | Knowledge Graph |
| --- | --- |
| ![Spiral galaxy with a bright core and six labeled folder groups](docs/visual-review/verified/after-02-galaxy-1440x900.png) | ![NovaChat surrounded by seven linked notes on a dashed orbit](docs/visual-review/verified/direct.png) |
| Browse the whole vault along spiral arms. Decorative stars stay out of note counts and search. | Focus on a note to see its direct links. Choose **2nd orbit** to include notes two links away. Dashed paths are guides. |

### Follow a connection

1. Switch to **Graph**, expand **Projects**, and select **NovaChat**. The inspector opens without moving the camera.
2. Choose **Focus**, then select **WebSockets** under **Connected notes**. Choose **Focus** again.
3. Press **Back** to restore NovaChat's camera angle, zoom and filters. Choose **Open note** to read or edit the Markdown.

Choose **List view** for a searchable table. It opens automatically on narrow screens and when WebGL 2 is unavailable. [Mobile list](docs/visual-review/verified/after-08-narrow-390x844.png) · [Mobile editor](docs/visual-review/verified/mobile-editor.png)

## Write and recover notes

Choose **Today**, add a line containing `[[NovaChat]]`, and save. The link appears in Graph and in NovaChat's backlinks. **New note** accepts nested folders such as `Research/Ideas` or `/` for the vault root.

The disk demo autosaves after 900 ms. A writable test vault waits 2.6 seconds. Wait for **Unsaved** and **Saving…** to clear before closing. If a note changes elsewhere, choose **Save as copy** to keep both versions. Open **Vault settings** in the navigator for version history and recovery.

| Mac shortcut | Action |
| --- | --- |
| Cmd+K | Search titles, aliases, text, tags and folders |
| Cmd+Option+N | Capture a note |
| Cmd+Shift+D | Open today's journal |
| Cmd+S | Save now |
| Cmd+B | Toggle the navigator |
| H | Hide or restore map controls |
| Esc | Dismiss the current overlay |

Ctrl also works in place of Cmd. Browsers may reserve some shortcuts.

## Ask an agent

Choose Google Antigravity, OpenAI Codex or Claude Code. Select excerpts, edit the task and check the full preview before copying. Excerpts start unchecked. You decide what to paste into an external tool. Orbit sends no note text to an AI provider.

Paste the response back into Orbit and choose **Save as linked draft**. Orbit creates a Markdown file in `AI Lab/Drafts/` with the source link, agent name and timestamp.

## Development and performance

Orbit uses Next.js, React, TypeScript and Three.js. A local Node.js route handles filesystem access. Search and link indexing run in the browser. No database, hosting account or AI key is required.

Stop the development server before building. Run these checks from the project root.

```sh
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
```

Run `npm start` to serve the production build on loopback. The tests and benchmark use temporary data.

On an Apple M1 Pro, short headless Chrome samples averaged **60 fps** in all three views with 22 to 10,000 notes. Switching to the 10,000-note dataset took **228 ms**. The [Phase 3.5 report](docs/3D-REDESIGN.md) explains the rendering resolution, timing method and untested cases.

[Architecture](docs/ARCHITECTURE.md) · [Storage and editor QA](docs/QA.md) · [Benchmark data](docs/visual-review/verified/phase35-metrics.json)
