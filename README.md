# Orbit — Second Brain

Orbit turns Markdown notes into a 3D map. Each star opens a note, folders form constellations, and `[[WikiLinks]]` draw connections between ideas.

![Orbit’s Black hole view with six folder constellations around a glowing disc](docs/screenshots/01-black-hole-1440x900.png)

**Demo storage** · Orbit starts with 22 sample notes in English and Khmer. Edits, starred notes, and preferences stay in this browser’s local storage. Clearing site data removes your changes. Orbit doesn't read or write files in an Obsidian vault.

## Run locally

This repository currently contains the project overview and screenshots. If you have the Orbit source, run these commands from the folder containing `package.json` using Node.js 24 and npm. No API keys or database setup are required.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). If that port is busy, use the address printed in the terminal.

## Explore the demo

1. **Find a project.** Press `Cmd+K` or `Ctrl+K`, search for **NovaChat**, and open the note. Search also matches note text, aliases, folders, and tags.
2. **Follow a link.** Open `[[WebSockets]]` in the note, then use **Backlinks** to see which other notes mention it.
3. **Explore the map.** Switch to **Graph**, select a star, and choose **Focus** to highlight its neighbors. **Black hole** groups notes by folder. **Galaxy** offers five layouts under **Customize**.
4. **Write a daily note.** Choose **Today** to open the editor. Switch to **Split** for a live preview and save with `Cmd+S` or `Ctrl+S`. Choose **Today** again to reopen the same entry.

On a narrow screen or without WebGL, use **List view** to search and open notes.

| Graph and Markdown reader | Search in Khmer |
| --- | --- |
| ![NovaChat open beside its linked notes](docs/screenshots/04-novachat-reader-drawer.png) | ![Global search returning Khmer journal entries](docs/screenshots/06-global-search-khmer.png) |

## Ask an agent

Select paragraphs in **Ask an agent**, review the prompt, and copy it into AGY, Codex, or Claude Code. Paste the response back into Orbit to save it as a linked draft in `AI Lab/Drafts/`. Orbit makes no direct calls to these services.

## Development

Orbit uses Next.js, React, TypeScript, and Tailwind CSS. React Three Fiber renders the map with Three.js.

```sh
npm run typecheck
npm run build
npm start
```
