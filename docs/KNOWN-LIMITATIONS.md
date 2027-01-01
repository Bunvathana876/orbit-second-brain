# Known limitations

## Data protection

- **One editor per note.** Orbit can detect committed changes. Obsidian 1.15.1 held a change in memory for about two seconds in testing. A faster Orbit save replaced an uncommitted native edit. Waiting 2.6 seconds before autosave mitigated the reproduced sequence. Command+S bypasses the delay. A slower external save or a different order of typing can still lose text. Wait for the other app to refresh before switching.
- Local saves use a hash check, synced staging file and atomic publication. An independent writer can still race the last check and rename. No cross-process lock, protection from malicious local filesystem races, or power-loss durability guarantee. Keep a single local server and independent backups.
- Closing a dirty tab gives a browser warning when allowed and attempts a local history snapshot. Small requests share a limited browser queue. Large requests start at the close warning and can be cancelled when the page exits. No recovery guarantee for force quit, crashes, power loss, unfinished capture forms or unimported responses. **Save and verify before closing.**
- State and revisions are private plaintext. History can grow indefinitely. Moving, copying or replacing a vault changes the state lookup. Earlier state stays on disk. Device and inode reuse is possible. Use distinct paths and state folders for separate vaults.
- Discovery ignores hidden and symbolic entries. Hard links, unsupported names, invalid UTF-8 and files over 8 MiB cannot be edited normally. Skipped Markdown can appear missing in the graph. Unreadable directories or invalid settings can still block loading. Replacing a file may change permissions or extended metadata. The optional browser demo depends on browser storage and has no disk history.
- Loopback limits network exposure. A program with local user privileges can access the files or call the API. Never tunnel this server or connect it to public hosting.

## Compatibility and scale

- Orbit implements common YAML properties, WikiLinks and ATX headings. It preserves raw Markdown. It does not implement the full Obsidian renderer, arbitrary YAML semantics, binary media embeds, all relative-link variants, community plugins or Obsidian bookmark and daily-note settings. Local note embeds show a bounded plain-text preview. Anchors open the target in the reader. Today defaults to `Journal/YYYY-MM-DD.md`. Favorites belong to Orbit.
- Visible tabs poll about every 3.5 seconds and on focus. An unchanged poll still scans metadata. A changed vault transfers a full snapshot. Graph layout runs on the main thread. Larger files, dense links and many folders may perform differently from the six-folder benchmark.
- The sidebar limits large folder previews and global search shows the best 25 results. Use List view to browse more. Ghost stars are suppressed over 100 visible notes. Culling removes some labels at crowded angles. Motion pause allows explicit navigation and a short settling interval.
- Tests used Chrome on macOS and simulated narrow viewports. Physical phones, Safari, Brave, assistive technology, unplugged networking, host clipboard permissions, hours-long memory behavior and hardware GPU load remain unverified. No live AI service was used. Claude Code is optional.

See [QA](QA.md), [performance evidence](PERFORMANCE.md) and [recovery](BACKUP-RECOVERY.md).
