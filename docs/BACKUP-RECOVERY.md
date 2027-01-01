# Back up and recover Orbit

## Make a separate backup

1. Save active work. Wait for saving to finish, verify the disk text and quit both apps. Stop the server. Include any separate copies you made during conflicts.
2. Use a protected local backup drive. Keep the backup outside the project, vault and state folder. In Finder, **Command+Shift+G** opens paths such as `~/.orbit-local`. The disk demo lives inside that folder. A configured vault is separate. A custom `ORBIT_DATA_DIR` replaces the default state path.
3. Copy the **entire** vault, including hidden Obsidian configuration and attachments. Also copy the state folder, which contains private plaintext revisions, settings and favorites. Retain dated backups. Never put them in Git.
4. Restore into an empty, separate test location. Compare files and open samples read-only before trusting a backup. Check Khmer, timestamps where important, YAML, a daily note, attachments, and recent drafts. Keep the originals intact.

These Terminal commands are for the **disposable test in [Start Here](../START-HERE.md)**. Keep the same Terminal window and environment variables. The temporary backup demonstrates the procedure. For lasting protection use an independent drive.

```sh
backup="$(mktemp -d)"
restored="$(mktemp -d)"
ditto "$ORBIT_VAULT_PATH" "$backup/notes"
ditto "$ORBIT_DATA_DIR" "$backup/state"
ditto "$backup" "$restored"
diff -qr "$ORBIT_VAULT_PATH" "$restored/notes"
diff -qr "$ORBIT_DATA_DIR" "$restored/state"
```

Investigate any differences or errors. These comparisons cover file contents, not all macOS metadata. The optional browser-only demo uses browser storage and is outside this procedure.

## Choose a recovery path

- **Unsaved or failed save** — Keep the tab open. Copy text into a new protected local file first. Check free space, permissions and the active vault. Press Save to retry. Do not reload to clear an error.
- **Conflict** — Stop typing in the other app. Use **Save as copy**, then compare the two files before merging. **Load external** or **Discard edits** abandons your local edits. After an external rename, check the old folder for the copy.
- **Earlier version** — In writable mode select the original. Click the storage label at the bottom of the sidebar → **Version history** → **Recover as copy**. UTC timestamps indicate archive time. Look for `(recovered)` after the next poll. Confirm the new file before editing.
- **Unfinished New note** — Reopen New note in the same tab after a reload. Orbit stores the four fields in plaintext session storage for that vault until creation or confirmed discard. Closing the tab, browser storage limits or clearing site data can lose the form. A duplicated tab can inherit an initial copy, then edits independently.
- **Accidental exit** — A dirty disk editor attempts to send its current text to local history on page exit. Look for **Unsaved** in that same history list. The original file stays unchanged by this request. Small drafts use an exit beacon. Above 60 KiB including JSON and UTF-8 encoding, Orbit starts a normal request while the browser warning is open. Cancelling that warning may still leave a recovery entry. Quitting, crashing, large edits, a stopped server, or write errors can defeat this safeguard. It does not cover the New note form or agent response box.
- **Deleted or moved note** — Prefer an independent backup. If necessary, examine a copy of `<state>/<vault hash>/history/<note hash>/`. The note hash is SHA-256 of the exact vault-relative path with extension. The vault hash is described below. A restored vault at a different path has a different history lookup. Search revision files locally by date or unique text, then copy the verified text to a new filename. Never edit history in place.
- **Interrupted publish** — With Orbit stopped, preserve the folder before investigating hidden `.orbit-*.tmp` files. They can be partial writes or a second link to an already published file. Orbit blocks hard-linked notes. Verify independent copies before any cleanup. A revision is created before an update, so even a failed save can have a history entry.

History only covers revisions Orbit itself recorded. It does not archive every external edit or protect against disk loss. Use one Orbit server and one editor per note. Before changing editors, verify the previous change has reached disk and the other app has refreshed.

## State after an upgrade or restore

Orbit now separates settings, history and drafts by the SHA-256 of `canonicalPath:device:inode`. Older versions hashed only the canonical path. A replacement folder can contain unrelated notes, so Orbit leaves legacy state intact and starts fresh instead of importing it automatically.

Before upgrading, back up the entire state folder. To inspect older material, work on a copy of that backup. Find the previous state folder by its date and confirm its identity against known content. Inspect raw Markdown under `history/` and `drafts/` locally, keeping draft metadata beside its file. Recover selected text to a new file in a separate writable test vault. Never merge unknown state into a live vault. Returning the original directory to the same path on the same filesystem restores its identity if its inode is unchanged.
