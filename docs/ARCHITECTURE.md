# Orbit architecture

Orbit is a single-user Next.js application. The browser renders React and Three.js, edits Markdown and builds the link index. Only the Node.js route touches the filesystem. There is no database or model client.

## Data flow

1. [OrbitProvider](../src/context/OrbitContext.tsx) requests a snapshot through [HttpVaultRepository](../src/lib/vault/http.ts). The first result binds the tab to a vault identifier, then the provider loads favorites and preferences. Loading failures surface in the UI. Orbit never silently switches to a different vault on error.
2. [POST /api/vault](../src/app/api/vault/route.ts) requires a loopback Host, matching HTTP Origin, JSON and a bounded request length. Responses use `no-store`. Only named operations reach [FilesystemRepository](../src/lib/vault/filesystem.ts). The server derives paths from local configuration. Later requests include an identifier derived from the canonical path, device and inode. The server also rechecks the root identity. A different folder at the same path invalidates the old session. Drafts, history and settings use that same identity. Older path-only state remains separate for [manual recovery](BACKUP-RECOVERY.md). This identifier is not a login credential.
3. Both adapters implement [VaultRepository](../src/types/orbit.ts). The disk adapter adds snapshot, folder and history operations. The [original browser adapter](../src/lib/vault/repository.ts) retains demo reset and simulated external changes. The benchmark datasets are in-memory and do not replace the configured vault.
4. A visible tab polls every 3.5 seconds and on window focus. The server scans directory entries and compares file identity, size and modification/change times. Unchanged files reuse decoded Markdown. An unchanged snapshot omits the notes. Changed snapshots send the full list and the client reuses unchanged note objects. Saves also update the client immediately. The client ignores stale poll responses during writes.

## Writing and recovery

- Relative paths identify notes. The scanner visits visible directories and UTF-8 `.md` files only. The root folder displays as `/`. Nested folders retain their entire relative path. Hidden entries and symbolic links are skipped during discovery. Explicit reads check directory components, real paths, file type and hard-link count. File opens use no-follow flags. Explicit reads of invalid or unsafe files fail closed. Discovery counts skipped unsupported Markdown files and the UI warns when the index is incomplete.
- New notes and folders are validated on the server. New filenames use normalized case-insensitive collision checks and numeric suffixes. Daily notes can reuse an existing dated file. A same-directory temporary file is created exclusively, written and synced. A hard link publishes a new file without replacing an existing path. Atomic rename publishes updates after a second version check.
- Every disk update requires the content digest from the editor's original version. Orbit writes the previous content to history before replacing the file. If disk content differs, it returns a conflict instead. The editor retains unsaved text and blocks autosave until resolution. Recovery always creates a new file.
- Disk demo edits debounce for 900 ms. Configured-vault edits wait 2.6 seconds to allow pending native writes to reach disk. Manual saves bypass the timer. Dirty editors register an exit warning. A local rescue request archives the current draft as a separate unsaved revision. Up to 60 KiB of encoded payload uses a pagehide beacon. Larger requests start during beforeunload and may finish even if the user cancels. Delivery is best effort.
- Browser textareas normalize newlines. [The parser](../src/lib/markdown/parser.ts) restores the source newline style for edits and preserves unchanged prefix and suffix lines. Saving writes raw text, without serializing the parsed YAML. New daily notes use the browser's local calendar date.
- Preference changes are batched separately from edits. Favorites, recent IDs and appearance settings go into `settings.json` under a per-vault state directory. These are Orbit settings. Orbit leaves Obsidian's own configuration untouched.

## Index and rendering

The Markdown parser handles ordinary scalar properties, tag and alias lists, inline tags, ATX headings, backticks and tilde code fences. The link resolver records incoming references with context and line numbers. It flags ambiguous targets instead of guessing. Missing headings are marked. Multiple links between the same two notes produce one undirected graph edge. Backlinks retain individual occurrences. Relative-folder shortcuts, embeds, block references and complex YAML interpretation are outside the tested subset.

Indexed search uses precomputed lowercase fields and ranked substring matching. Global search shows the top 25 matches. List view can browse all visible matches. Folder filters use exact folder paths.

A weak cache reuses parsing for unchanged objects. Prose edits with unchanged relationships, headings, aliases and tags reuse existing graph and layout inputs. Structural changes rebuild the shared index. The [layout engine](../src/lib/spatial/layouts.ts) preserves the six original anchors and derives stable positions for other folders. Black hole retains decorative constellation lines and reveals real links on selection. Galaxy mixes those lines with relationships. Graph draws the resolved relationships. Empty folders have no stars or map labels. Instanced stars use a color lookup per note instead of scanning all notes for each filament on every frame.

## Trust and limits

The editor renders text through React elements. Markdown cannot insert active HTML, run shell commands or cause image downloads through the renderer. The agent dialog copies a reviewed text prompt manually. A pasted response is stored as text in a new draft. Other applications and Obsidian plugins may interpret the same files differently.

The intended environment is a trusted Mac and one local Orbit process. Local programs with the same user permissions can read the files or call the loopback API. Content checks and atomic rename cannot lock out another application in the final check-to-rename interval or a hostile local process racing directory replacement. Do not share the server through tunnels. History is plaintext and unbounded. See [the backup guide](OBSIDIAN-SETUP.md).
