# Obsidian setup and recovery

## Start with disposable files

With no local overrides, `npm run dev` creates the demo on first access at `~/.orbit-local/demo/`. The sidebar says **Disk demo**. Closing a browser or restarting Next.js does not reset it. The original Phase 1 browser demo remains available with `NEXT_PUBLIC_ORBIT_BROWSER_DEMO=1 npm run dev`. Use the same browser origin and profile as before to see earlier browser edits. There is no automatic migration. For a production build, that public switch is set at build time.

For an independent test with your own small example, run these commands in the project folder in one terminal. Keep this shell open to reuse the paths.

```sh
trial="$(mktemp -d)"
mkdir -p "$trial/notes/Ideas"
printf '# Start\n\n[[Ideas/Practice|Open practice]]\n' > "$trial/notes/Start.md"
printf '%s\n' '---' 'tags: [study]' 'aliases: [Exercise]' '---' '# Practice' 'សួស្តី [[Start]]' > "$trial/notes/Ideas/Practice.md"
printf 'Test folder is %s\n' "$trial/notes"
export ORBIT_DATA_DIR="$trial/state"
export ORBIT_VAULT_PATH="$trial/notes"
export NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0
ORBIT_ALLOW_WRITES=0 npm run dev
```

1. Visit [127.0.0.1:3000](http://127.0.0.1:3000) or the displayed port. Confirm **Read-only**, two notes and one connection. Search for `Exercise`.
2. In Obsidian, choose **Open folder as vault** and select only the printed test folder. Keep community plugins disabled. Edit Practice there. Orbit should refresh within a few seconds while visible. Hidden Obsidian configuration stays outside Orbit's note index.
3. Stop Next.js with Ctrl+C. In the same shell, run `ORBIT_ALLOW_WRITES=1 npm run dev`. Reload the page and confirm **Local vault**. Capture a test note and confirm that Obsidian sees the file. Test recovery below.
4. Stop the server. Run `unset ORBIT_VAULT_PATH ORBIT_DATA_DIR NEXT_PUBLIC_ORBIT_BROWSER_DEMO` to leave this shell's test configuration. Check for any `.env.local` overrides before starting the default demo again. Temporary directories are disposable and may be cleaned by the OS.

## Connect a personal vault later

**Wait for independent review and a verified backup.** The project ships without a personal path. Never use a live vault for development, benchmarks, or agent QA.

1. Quit applications that write to the vault. Make a dated, independent backup containing the entire folder, including hidden files and attachments. Restore the backup into a second folder and verify note counts and a sample of Khmer, YAML and attachment links.
2. Test that restored copy first. In your own local `.env.local`, set `ORBIT_VAULT_PATH` to its existing absolute path and `ORBIT_ALLOW_WRITES=0`. See [the example](../.env.example). Use a dedicated directory outside the project and Orbit data directory. Avoid symlinks and cloud-synced locations.
3. Restart the server and reload all tabs. Confirm the badge, expected notes and links. A path change must be made on the server. The browser cannot choose another root. Use one Orbit server and one active editor for a file.
4. Only after the copy passes read-only, edit, conflict, restart and restore checks should the owner consider pointing at the original, initially read-only. Write access is a separate choice made by setting `ORBIT_ALLOW_WRITES=1` and restarting. Leaving it at `0` still permits Orbit preferences and favorites in its separate state directory.
5. To disconnect, stop Orbit, remove the path and write flag from local configuration and the shell, restart and reload. Check **Disk demo** before experimenting.

## Backup and recovery

- Keep independent backups of the vault **and** `~/.orbit-local/` (or your configured data directory). Revisions and settings are private, plaintext data. Use protected local storage and encrypted backups. Revisions accumulate until managed manually.
- For an edit conflict, stop editing in the other application. Choose **Save as copy** to retain your latest Orbit draft alongside the disk file. Compare both before merging manually. **Load external** discards local edits after confirmation. For an external rename or deletion, the copy is saved under the original folder. A failed save leaves the draft in the editor. Before reloading, copy it to a safe local file.
- For an earlier Orbit save, select the note, click the storage label at the bottom of the sidebar, choose **Version history**, then **Recover as copy**. The UTC timestamp records when Orbit saved the previous content. Search for `(recovered)` after the next refresh. The current file is left in place.
- For a lost file or an unavailable history panel, stop Orbit and restore the independent backup to a separate folder first. The state directory also contains `<vault hash>/history/<note hash>/*.md`. Hashes are SHA-256 of the canonical absolute vault path and the exact vault-relative file path including extension, respectively. Paths and case matter. Copy a verified revision to a new filename. Renaming a note or moving a vault changes its history lookup.
- Orbit retains the previous content before its own updates. Edits made entirely outside Orbit, newly created files and keystrokes still in the debounce window may have no revision. Do not rely on history alone.
