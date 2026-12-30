# Orbit — Second Brain

Explore Markdown notes as a 3D map. Each star opens a note, each folder forms a constellation, and WikiLinks connect related ideas.

![Orbit's Black hole view with six demo folders around a glowing disc](docs/screenshots/01-black-hole-1440x900.png)

**[Start here on a Mac](START-HERE.md)** · [Phase 3 review](docs/FINAL-REVIEW.md) · [Backup and recovery](docs/BACKUP-RECOVERY.md)

**Use disposable data during testing.** The default disk demo creates 22 English and Khmer notes in `~/.orbit-local/demo/`. Changes survive a restart. A separate vault requires explicit configuration and opens read-only by default. Test against a disposable folder before considering personal data.

## Start on a Mac

Use Node.js 24 and npm. From the local project folder containing `package.json`, run

```sh
npm ci
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Use the port printed by Next.js if it changes. Stop with Ctrl+C. No database, AI keys, or hosting account is required.

For a production build on the same Mac, stop the development server first, then run `npm run build` and `npm start`. Both server scripts bind to loopback.

## Try the workspace

1. Search for **NovaChat** and follow `[[WebSockets]]`. Use **Backlinks** to return.
2. Choose **Today** and write a line containing `[[NovaChat]]`. Press **Cmd+S** and wait for **Unsaved** and **Saving…** to clear. Use one editor per note. The disk demo waits 900 ms before autosave and configured vaults wait 2.6 seconds. The new connection appears in **Graph**.
3. Use **Black hole** to browse folders, **Galaxy** to explore layouts, and **Focus** to highlight neighbors. Choose **List view** for a searchable table.
4. Use **New note** for quick capture. Enter a nested path such as `Research/Ideas` or `/` for the vault root. Use the storage button at the bottom of the sidebar for folder creation and version history.

| Graph and Markdown reader | Search in Khmer |
| --- | --- |
| ![NovaChat beside its linked notes](docs/screenshots/04-novachat-reader-drawer.png) | ![Search results for Khmer journal notes](docs/screenshots/06-global-search-khmer.png) |

These images show Phase 1 demo content. See [Phase 3 screenshots and QA](docs/QA.md) for the current controls.

| Shortcut on Mac | Action |
| --- | --- |
| Cmd+K | Search titles, aliases, text, tags and folders |
| Cmd+Option+N | Capture a new note |
| Cmd+Shift+D | Open today's journal |
| Cmd+S | Save now |
| Cmd+B | Toggle the sidebar |

Ctrl also works as the modifier in place of Cmd. Browsers can reserve shortcuts.

## Ask an agent

Choose Google Antigravity (AGY), OpenAI Codex, or Claude Code. Select excerpts, edit the task and review the complete prompt before copying. No excerpt is preselected. Check selected text for private information yourself. Orbit does not send it to an AI provider.

Paste and review a response, then select **Save as linked draft**. Each draft gets a new Markdown file in `AI Lab/Drafts/`, a source link, agent name and timestamp.

## Storage and verification

- [Obsidian setup, backups and recovery](docs/OBSIDIAN-SETUP.md) covers test vaults, write access, and the original browser demo.
- [Architecture](docs/ARCHITECTURE.md) explains the repository, indexing and local API.
- [Phase 3 performance](docs/PERFORMANCE.md) covers 100 to 10,000 notes on an M1 Pro. [Earlier results](docs/TEST-RESULTS.md) are retained for comparison.
- [Engineering handoff](docs/HANDOFF.md) and [Phase 3 review](docs/PHASE-3-REVIEW.md) describe remaining checks.

```sh
npm test
npm run typecheck
npm run lint
npm run benchmark
npm run build
```

The tests and benchmark generate temporary files. They do not require a configured vault.
