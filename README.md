# Orbit — Second Brain

Orbit turns a folder of Markdown files into a 3D map you can explore and edit on your Mac. Each note is a star. Follow a `[[WikiLink]]` to a related idea, open the reader, and return to the same spot on the map.

[Watch the 10-second walkthrough](docs/visual-review/verified/orbit-phase3.5-walkthrough.mp4) · [Mac setup](START-HERE.md) · [Phase 3.5 report](docs/3D-REDESIGN.md)

![Black Hole view with six demo folders arranged around a glowing accretion disc](docs/visual-review/verified/after-01-black-hole-1440x900.png)

> [!IMPORTANT]
> **Use a verified, separate copy for read-only vault tests.** Keep the original disconnected. Use the synthetic demo for editing and recovery practice. See [backup and recovery](docs/BACKUP-RECOVERY.md).

## Run the demo

Install Node.js 24 and npm. Use a fresh checkout without local environment files. In a terminal on your Mac, run

```sh
git clone https://github.com/Bunvathana876/orbit-second-brain.git
cd orbit-second-brain
npm ci
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
export ORBIT_DATA_DIR="$(mktemp -d)/state" NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0
npm run build
npm start
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) or the loopback address printed by Next.js. Confirm **Disk demo** and **22 notes**. The sample includes English and Khmer notes connected by 38 links. Stop the server with Ctrl+C.

Reuse the same state directory to keep demo edits. With no overrides, the demo lives in `~/.orbit-local/demo/`. For a verified copy, set `ORBIT_VAULT_PATH` to the copy, `ORBIT_DATA_DIR` to a separate empty folder and `ORBIT_ALLOW_WRITES=0`. Keep browser demo mode off. Confirm **Read-only** before browsing. See [Obsidian setup](docs/OBSIDIAN-SETUP.md).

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

Orbit keeps notes portable so you can explore relationships without moving your work out of Obsidian. Edit raw Markdown in English or Khmer, including YAML frontmatter. The reader resolves common WikiLinks and heading links, shows backlinks in context and flags ambiguous targets.

In the demo, choose **Today**, add a line containing `[[NovaChat]]`, and save. The link appears in Graph and in NovaChat's backlinks. **New note** accepts nested folders such as `Research/Ideas` or `/` for the vault root.

The disk demo autosaves after 900 ms. A writable test vault waits 2.6 seconds. Wait for **Unsaved** and **Saving…** to clear before closing. A manual save during an active write queues another save.

### How recovery works

- **Refresh or crash.** Each window gets its own editing session, including duplicated tabs. Orbit checkpoints open note drafts separately from saved notes. Reopen the note to review a surviving draft. Saving in another window leaves the first draft intact.
- **Large drafts.** The server stores raw Markdown outside the vault. Tests cover a 6.6 MB multiline draft. Browser storage is limited and a crash before the first successful checkpoint can lose recent edits.
- **Conflicts.** If the disk version changes or disappears, keep your work with **Save as copy**. Restoring a stale draft pauses autosave for review.
- **History.** Inspect earlier versions under **Vault settings**. Recovery creates a new file in writable mode. Read-only mode blocks note changes, recovery writes and draft discard. Orbit can still store preferences separately.

See [data protection and regression tests](docs/PHASE-4.2-DATA-PROTECTION.md) for details.

### Keyboard shortcuts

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

## Hand off a task manually

Choose Google Antigravity, OpenAI Codex or Claude Code. Select excerpts, edit the task and check the full preview before copying. Excerpts start unchecked. You decide what to paste into an external tool. Orbit sends no note text to an AI provider.

Paste the response back into Orbit and choose **Save as linked draft**. Orbit creates a Markdown file in `AI Lab/Drafts/` with the source link, agent name and timestamp.

## Local-first architecture

Orbit uses Next.js, React, TypeScript and Three.js. A local Node.js route handles filesystem access. Search and link indexing run in the browser. No database, hosting account or AI key is required.

The loopback API checks the vault identity and file version before publishing changes atomically. Search, backlinks and all three maps use the same index. See [architecture](docs/ARCHITECTURE.md).

## Development and testing

Use the isolated demo environment above. Stop the development server before building. Run these checks from the project root.

```sh
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
```

For development, run `npm run dev` in the isolated demo environment. Stop it before building. Run `npm start` to serve the production build on loopback. For the ten browser checks, leave port 39119 free and install Google Chrome. The suite starts its own production server with temporary synthetic notes. Install Playwright outside the project.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-save --ignore-scripts --no-audit --no-fund playwright@1.66.1
NODE_PATH="$tools/node_modules" node tests/browser.cjs
```

Open **View** to choose between **Cinematic 3D** (default) and **ASCII** (Canvas 2D Event Horizon Black Hole, Spiral Bloom Galaxy, and orbital Knowledge Graph with zero WebGL context overhead), plus **Local AI** (zero continuous idle rendering and minimal background polling when running local LLMs alongside Orbit), **Eco**, **Balanced** (default), **Perf**, or **Auto**. Switching to **ASCII** or **List view** unmounts the WebGL canvas completely to free unified GPU memory.

[Architecture](docs/ARCHITECTURE.md) · [ASCII Mode](docs/ASCII-MODE.md) · [Storage and editor QA](docs/QA.md) · [Local AI & Apple Silicon performance](docs/LOCAL-AI-PERFORMANCE.md) · [Benchmark data](docs/visual-review/verified/phase35-metrics.json)

## Current limits

Use one local server and one editor per note. Orbit cannot see unsaved changes in another app, and an external write can race the final rename. Drafts and history are plaintext and can accumulate. Keep independent backups.

Discovery skips hidden entries and symlinks. The note limit is 8 MiB. Complex YAML, embeds and block references have limited support. See [known limitations](docs/KNOWN-LIMITATIONS.md).

## Roadmap

See the [prioritized update list](UPDATE-LIST.md) for what to do next, how to verify each task and which ideas to try later.

| Phase | Status | Scope |
| --- | --- | --- |
| 1–3 | Complete | Local Markdown storage, editing, indexing and integration tests |
| 3.5–4.1 | Complete | Three redesigned maps and UI approval |
| 4.2–4.2.2 | Complete | Data protection, recovery corrections and window isolation |
| 4.3 | Restore verified | Verify a protected backup and an independent test copy locally |
| 4.4 | Read-only check passed | Inspect only the copy in read-only mode and verify it remains unchanged |
| 4.4.1 | Complete on synthetic data | Distinguish duplicate titles and choose ambiguous WikiLink destinations |
| 4.5D.1 | Complete on synthetic data | Fix New Note reopening and isolate undo history per note |
