# Orbit — Phase 4.2 | Data Protection & Reliability · 30 December 2026

**Readiness assessment:** 🟢 **READY FOR CONTROLLED READ-ONLY TESTING** — Ready for a future test with a separate, backed-up vault copy (`ORBIT_ALLOW_WRITES=0` first). Do **not** point Orbit at the original personal vault with writes enabled based only on synthetic tests.

---

## 1. Pre-Edit Safety Backup

Before modifying any file in Phase 4.2, a verified timestamped backup of the repository (excluding `node_modules`, `.next`, `.orbit-data`, and `.env*`) was created while preserving all prior backups in `../orbit-backups/`:

- **New backup path:** `../orbit-backups/orbit-pre-phase4.2-20261230-152247`
- **Verification:** `113` files across `src/`, `tests/`, and `docs/` matched byte-for-byte via `diff -rq`.
- **Preserved prior backups:** `orbit-pre-phase3.5-20261230-1006`, `orbit-mid-phase3.5`, `orbit-continuation-20261230-131319`.

---

## 2. Initial Audit Findings (16 Areas)

### 2.1 Existing Protections Verified Intact
- **Atomic writes & exclusive creation:** `publish()` creates same-directory `.orbit-<uuid>.tmp` files exclusively (`O_WRONLY | O_CREAT | O_EXCL`), writes and calls `fsync()`, then uses `link(2)` for new notes and rechecked `rename(2)` for updates.
- **Stale-version conflict checks:** Updates require `expectedVersion` (SHA-256 of raw Markdown content) and check both before archiving and immediately before `rename(2)`. Conflicts return external text without overwriting disk and pause autosave.
- **Pre-update history archiving:** Previous content is archived to `<state>/<vaultHash>/history/<noteHash>/` before replacing a file; recovery always creates a separate `(recovered)` copy.
- **Vault boundaries & security:** Loopback-only `Host`/`Origin` enforcement, vault root identity bound to `(canonicalPath, dev, ino)`, `O_NOFOLLOW | O_NONBLOCK`, hard-link (`nlink === 1`) and 8 MiB file checks, hidden/symlink skipping, and strict server-side `requireWrite()` on every mutation.
- **Markdown & Unicode preservation:** UTF-8 strict decoding with `ignoreBOM: true`, `preserveLineEndings()` preserving CRLF/CR/mixed endings and untouched YAML frontmatter byte-for-byte, full Khmer support in filenames, body, tags, aliases, and search.
- **Configured-vault autosave delay & manual AI handoff:** 900 ms disk-demo / 2,600 ms configured-vault autosave debounce; zero external network transmission; unchecked-by-default AI prompt excerpts.

### 2.2 Problems Discovered & Root Causes

| # | Severity | Confirmed Problem | Root Cause |
| --- | --- | --- | --- |
| 1 | **Critical** | **Large (>60 KiB) unsaved edits lost on fast tab close, reload, or browser crash** (reproduced 2/2 times on `tests/browser.cjs:321`). | `sendBeacon` caps at 64 KiB, so oversized edits relied solely on an async non-keepalive `fetch()` fired *after* `beforeunload` warning. When the leave dialog was accepted quickly (or on crash/force-quit), Chromium aborted the in-flight POST before it reached `/api/vault`. No durable draft existed independent of browser exit events. |
| 2 | **High** | **External deletion/rename or mid-save edit race showed a dead-end "Press Save to retry" error instead of offering "Save as copy".** | `FilesystemRepository.saveNote()` threw `VaultError` when the file or parent folder disappeared (or when the pre-rename recheck detected a concurrent edit) instead of returning a structured `VaultConflict` (`deleted: true` / latest external note). |
| 3 | **High** | **`Save as copy` and `Recover as copy` failed on valid pre-existing Obsidian filenames containing `[`, `]`, `#`, `|` or long Khmer UTF-8 titles (>230 bytes).** | Both paths appended `" (Orbit copy)"` or `" (recovered)"` to the raw title and routed through `saveNote()`'s strict new-note title validation (`!/[\[\]#|]/` and `<= 255` UTF-8 bytes), rejecting conflict/recovery saves and risking unsaved work. |
| 4 | **High** | **Pressing `Cmd+S` while an earlier save was in flight silently dropped the follow-up save.** | `saveActiveNote()` returned `false` immediately when `saving.current === true` without queueing a fresh follow-up flush. |
| 5 | **Medium** | **A single unreadable (`chmod 000`) or oddly-named (`Archive `, `Notes: 2025`) subdirectory crashed the entire vault scan.** | `walk()` caught errors for individual `.md` files, but descended into child directories without `try/catch`, failing the entire `listNotes()`/`snapshot()` call. |
| 6 | **Medium** | **Corrupt `settings.json` locked the user out of the entire vault.** | `settings()` threw uncaught `SyntaxError`/`VaultError` during app boot instead of quarantining the broken preference file and falling back to defaults. |
| 7 | **Medium** | **Updating an existing note silently changed its file permissions from `0o644` to `0o600`, and `publish()` did not `fsync` the parent directory or guard `finally` cleanup.** | `fs.openSync(temp, "wx", 0o600)` ignored existing file mode; `finally` called `fs.realpathSync(parent)` unguarded, which could mask a primary save error if the folder disappeared. |
| 8 | **Medium** | **Concurrent note creation (`Today` or same title in two tabs) could throw raw `EEXIST` (HTTP 500).** | `saveNote()` checked `readdirSync()` once before `fs.linkSync(temp, target)` and did not retry on `EEXIST`. |
| 9 | **Low** | **Version recovery waited up to 3.5 s for polling to show the recovered file, Read-only mode hid version history completely, and empty-canvas clicks while dirty double-fired the unsaved guard.** | `WorkspaceModals` did not register the returned copy in state and hid the history UI when `!writable`; `onPointerMissed` invoked both `selectStar(null)` and `selectFolder(null)`. |
| 10 | **Low** | **API route rejected `application/json; charset=utf-8` headers and threw HTTP 500 on malformed JSON or missing `input` payloads.** | Strict string equality on `content-type` and direct `input.id` dereferencing before validation. |

---

## 3. Improvements Implemented

1. **Durable In-Progress Draft Checkpoints & Non-Destructive Crash Recovery**
   - Added single-slot atomic server draft checkpoints under `<state>/<vaultHash>/drafts/<noteHash>.json` (`saveDraft`, `getDraft`, `clearDraft`, `rescueDraft`) so dirty drafts are persisted safely outside the vault without spamming `history/` or touching the original `.md` file.
   - Normal edits checkpoint after 400 ms (far earlier than the 2,600 ms configured-vault autosave); oversized edits (>55,000 chars) checkpoint immediately. Dirty drafts (<=3.5M chars) are also mirrored to vault-scoped `localStorage` so edits survive even if the local server stops.
   - Exit `rescue` now registers *before* `useUnsavedWarning`, dispatches the direct `beforeunload` POST first, and sends a tiny (~120 byte) `sendBeacon("rescueDraft")` on `pagehide` to promote any checkpointed large draft if the direct POST is aborted by fast teardown (with exact-content deduplication).
   - Opening a note with a newer durable draft shows a minimal non-destructive banner inside `NoteDrawer` (**Restore draft**, **Save as copy**, **Discard draft**) without modifying the disk file or altering the approved UI.
2. **Immediate Structured Conflict Handling for Deletion & Mid-Save Races**
   - `saveNote()` now returns `{ note: null, conflict: { deleted: true, ... } }` if a note or its parent folder was deleted/renamed externally, and catches mid-save pre-rename version mismatches via `ConflictError` to return `{ note: latest, conflict }` immediately. `OrbitContext` displays the Conflict Banner with **Save as copy** immediately.
3. **Collision-Safe Copy Titles & Concurrent `EEXIST` Retries**
   - Added `makeSafeCopyTitle()` (mirrored on client and server) to sanitize disallowed characters (`[\[\]#|\\/:]`) and trim UTF-8 byte length safely without splitting codepoints, guaranteeing `(Orbit copy)` and `(recovered)` copies stay within the 255-byte limit even for long Khmer or special-character Obsidian filenames.
   - `saveNote()` now handles `EEXIST` from `fs.linkSync()` cleanly inside its collision loop (returning the existing file when `openExisting === true`, or advancing to `title 2.md` for new notes).
4. **Queued Rapid Manual Saves**
   - Replaced dropped `Cmd+S` calls during in-flight saves with a React-state `pendingManualSave` flush that runs after `openedNote` updates to the fresh server version, preventing stale-version self-conflicts.
5. **Resilient Directory Scanning, Corrupt Settings Quarantine, Permission Preservation & Durability**
   - `walk()` catches `VaultError`/`EACCES`/`EPERM`/`ENOENT` on unreadable or oddly-named subdirectories and increments `skipped` while keeping root checks strictly fail-closed.
   - Corrupt `settings.json` files are moved aside to `settings.corrupt-<timestamp>.json` and fall back to defaults (incoming invalid `savePreferences` patches remain strictly rejected with HTTP 400).
   - `publish()` preserves existing read/write file permissions (`mode & 0o666`), runs best-effort parent directory `fsync()`, and wraps temp cleanup in `try/catch`.
   - `POST /api/vault` accepts `application/json` with charset parameters, checks actual body byte length `<= 20 MiB`, and returns HTTP 400 for malformed JSON or missing `input` fields.
6. **Recovery UX & Read-Only Inspection**
   - `WorkspaceModals` registers recovered copies immediately via `registerRecoveredNote(copy)` and allows inspecting version history safely in Read-only mode while keeping recovery mutations disabled and server-blocked.
   - Fixed double unsaved-guard prompts on empty-canvas click and ensured `NoteDrawer` `insertSyntax` fallback preserves CRLF/CR line endings.

---

## 4. Files Modified

- `src/types/orbit.ts` — Added `DurableDraft` type; updated `VaultRepository.saveNote` return type to allow `note: VaultNote | null` for deleted-note conflicts.
- `src/lib/vault/filesystem.ts` — Durable draft methods (`saveDraft`, `getDraft`, `clearDraft`, `rescueDraft`), `makeSafeCopyTitle`, structured deletion/mid-save conflicts, `EEXIST` retry loop, resilient subdirectory `walk()`, corrupt `settings.json` quarantine, permission preservation, parent directory `fsync()`, and guarded `finally` cleanup.
- `src/app/api/vault/route.ts` — Added `draftSave`, `draftGet`, `draftClear`, `rescueDraft` actions; hardened `content-type`, actual body byte length, malformed JSON, and optional `input` handling.
- `src/lib/vault/http.ts` — Exposed `getVaultKey()`, draft checkpoint methods, and `pagehide` `rescueDraft` beacon fallback for oversized drafts.
- `src/context/OrbitContext.tsx` — Durable draft checkpointing (`localStorage` + server single-slot), recovery state/actions, `beforeunload` ordering, `pendingManualSave` queue, deleted-conflict handling, safe copy titles, and `selectFolder` no-op guard.
- `src/components/editor/NoteDrawer.tsx` — Minimal non-destructive **Unsaved draft found** banner and consistent `preserveLineEndings` in `insertSyntax`.
- `src/components/modals/WorkspaceModals.tsx` — Immediate state registration on recovery and safe Read-only version history viewing.
- `src/components/three/UniverseCanvas.tsx` — Single-target empty-canvas click handling (`selectedNoteId` or `selectedFolder`).
- `tests/vault.test.mjs` — Added 6 Phase 4.2 regression test suites (28 tests total).
- `docs/PHASE-4.2-DATA-PROTECTION.md`, `docs/QA.md`, `docs/HANDOFF.md` — Phase 4.2 documentation (all prior evidence preserved).

No changes were made to Black Hole, Galaxy, Graph shaders/layouts, CameraRig, Sidebar, MapHud, CustomizePanel, or existing visual styles.

---

## 5. Actual Verification & Test Results

All tests ran on Apple M1 Pro (macOS Darwin `25.5.0`, Node `v24.19.0`, Next.js `15.5.31`, Google Chrome) using isolated disposable temporary folders with `ORBIT_VAULT_PATH` explicitly overridden or unset.

| Check | Command / Scope | Actual Result |
| --- | --- | --- |
| Node unit & regression tests | `npm test` (`tests/vault.test.mjs`) | **PASS — 28/28 tests passed** (`1.93 s`, 0 failures, 0 skipped). Covers durable drafts, crash recovery, deduplicated `rescueDraft`, read-only rejection, external deletion/parent-removal conflicts, rapid edits + permission preservation (`0o644`), special Obsidian characters & long Khmer copy titles, concurrent `EEXIST`, unreadable/odd subdirectories, corrupt `settings.json`, backup/restore round-trip, and API route validation. |
| TypeScript check | `npm run typecheck` | **PASS** — 0 errors. |
| ESLint check | `npm run lint` | **PASS** — 0 warnings or errors (Next.js deprecation notice only). |
| Production build | `npm run build` | **PASS** — compiled in `2.0 s` (`/` `53.5 kB`, First Load JS `156 kB`). |
| Existing browser end-to-end suite | `NODE_PATH="$tools/node_modules" node tests/browser.cjs` | **PASS — all 6 blocks passed**, including daily notes, discard, bilingual English/Khmer search, nested capture, all 3 AI handoffs, delayed save/undo, two-tab conflict copies, external rename, **large (70 KiB) close rescue**, exit recovery, and Read-only restart. |
| Phase 4.2 browser durability & non-regression suite | Temporary Playwright run against production server | **PASS — all 5 checks passed**: crash/reload draft recovery banner + CRLF/BOM/Khmer round-trip; rapid edits + queued `Cmd+S` during slow save; external deletion immediate conflict + safe `Save as copy` on `Meeting [2026] #1.md`; Read-only edit blocking + safe history view; zero page errors. |
| Visual non-regression inspection | High-resolution screenshots of Black Hole, Galaxy, and Focused Graph (`NovaChat`) in isolated `Disk demo` | **PASS** — Visually inspected all 3 modes; approved Phase 3.5 rendering, lighting, inspector, and controls are completely intact. |
| Indexing & layout benchmark | `npm run benchmark` | **PASS** — 10,000 notes: `331.77 ms` read, `209.15 ms` index, `57.09 ms` poll, `3.69 ms` median search (`4.83 ms` p95), `41.98 ms` cold Graph layout, `69 MiB` heap. |
| Backup & restore integrity | `ditto` vault + state to backup & restored folders, `diff -qr` | **PASS** — `diff -qr` reported zero differences; CRLF/BOM/Khmer/YAML content and read-only enforcement verified on restored copy. |

---

## 6. Remaining Risks, Limitations & Untested Scenarios

### Remaining Risks & Limitations
1. **Simultaneous unsaved native Obsidian buffers:** Orbit detects any edit committed to disk, and now checkpoints its own unsaved drafts independently, but **no filesystem API can inspect uncommitted text sitting inside Obsidian's memory buffer**. Editing the same note simultaneously in both apps before either saves can still cause the other editor to discard its unsaved buffer. **Rule: use one editor per note at a time.**
2. **Last-millisecond cross-process rename race:** While `publish()` rechecks `expectedVersion` immediately before `rename(2)` and returns a structured conflict if another writer modified the file before rename, POSIX `rename(2)` is not coordinated by cross-process advisory locks; an external writer finishing in the final microsecond between recheck and rename could still be overwritten.
3. **Plaintext local state & unbounded history growth:** `<state>/<vaultHash>/history/` and `drafts/` store plaintext Markdown and JSON. History files accumulate until pruned manually. Keep `<state>` on encrypted local storage (FileVault) and back it up separately.
4. **In-progress modal forms:** Durable draft checkpointing covers open Markdown notes in `NoteDrawer`; unfinished text inside the `New note` modal or pasted AI response box still relies on the browser's `beforeunload` warning.
5. **Single local Orbit server assumption:** Run one local Orbit server per vault; never tunnel or expose it beyond loopback (`127.0.0.1`).

### Scenarios Not Tested in Phase 4.2
- Live side-by-side retest with native Obsidian 1.15.1 on the Phase 4.2 build (prior native testing is documented in `docs/QA.md`).
- Hard macOS power loss / kernel panic / full-disk (`ENOSPC`) testing on physical APFS volumes (only synthetic unit tests and `SIGKILL` before rename in `tests/vault.test.mjs`).
- Safari, Brave, physical iOS/Android touch devices, and VoiceOver screen-reader traversal.
- Any real personal vault (strictly untouched per safety rules).

---

## 7. Instructions for Safely Testing a Separate Vault Copy (Next Phase)

When you are ready to test with a **separate copy** of your notes (never the original vault):

1. **Close Obsidian and any editors** so all pending edits are flushed to disk.
2. **Create an explicit, verified dated backup first** on a protected local drive outside the repo and outside `~/.orbit-local`. Chaining with `&&` ensures any failure stops immediately and never prints a false verification message:
   ```sh
   source_vault="/path/to/your/source-vault"
   backup_dir="$HOME/Orbit-Vault-Backups/vault-backup-$(date +%Y%m%d-%H%M%S)"
   mkdir -p "$HOME/Orbit-Vault-Backups" \
     && test -d "$source_vault" \
     && test ! -e "$backup_dir" \
     && ditto "$source_vault" "$backup_dir" \
     && diff -qr "$source_vault" "$backup_dir" \
     && printf 'Verified backup: %s\n' "$backup_dir"
   ```
3. **Create a separate disposable test copy from that exact verified path** (never point Orbit at the original vault or the only backup):
   ```sh
   test_root="$(mktemp -d)" \
     && test -d "$backup_dir" \
     && ditto "$backup_dir" "$test_root/vault-copy" \
     && diff -qr "$backup_dir" "$test_root/vault-copy" \
     && mkdir -p "$test_root/orbit-state" \
     && printf 'Verified test copy: %s\n' "$test_root/vault-copy"
   ```
4. **Launch Orbit in strict Read-Only mode first (`ORBIT_ALLOW_WRITES=0`)**:
   ```sh
   npm run build
   ORBIT_VAULT_PATH="$test_root/vault-copy" \
   ORBIT_DATA_DIR="$test_root/orbit-state" \
   ORBIT_ALLOW_WRITES=0 \
   NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0 \
   npx next start -H 127.0.0.1 -p 3000
   ```
5. **Verify in Read-Only mode:**
   - Confirm the top-left badge says **Read-only** (never `Local vault`).
   - Check note counts, skipped-file warning banner (if any unreadable/symlink/non-UTF-8 files exist), Khmer rendering, YAML properties, backlinks, search, and all three 3D modes.
   - Verify editing, New note, and recovery writes are blocked.
   - Stop Orbit (`Ctrl+C`) and verify `diff -qr` confirms **zero bytes changed** in `$test_root/vault-copy`.
6. **Clean up environment variables** (`unset ORBIT_VAULT_PATH ORBIT_DATA_DIR ORBIT_ALLOW_WRITES NEXT_PUBLIC_ORBIT_BROWSER_DEMO`) before returning to the default demo.

---

## 8. Final Readiness Assessment

🟢 **READY FOR CONTROLLED READ-ONLY TESTING** — Ready for a future test with a separate, backed-up vault copy (`ORBIT_ALLOW_WRITES=0`).

Orbit now provides durable crash/refresh draft recovery, immediate conflict detection for external deletions and mid-save races, safe conflict/recovery copy naming for special Obsidian and long Khmer filenames, queued rapid manual saves, resilient subdirectory scanning, corrupt-settings quarantine, and verified read-only enforcement — with 31/31 unit tests, full browser end-to-end tests, and 3-mode visual non-regression all passing. Do **not** enable writes on your original personal vault until controlled read-only and copy-write trials with your real folder structure and native Obsidian workflow pass independently.

---

## 9. Phase 4.2.1 — Independent Review Corrections (Codex Findings)

Following Codex's independent review of Phase 4.2, a fresh pre-edit safety backup was created at `../orbit-backups/orbit-pre-phase4.2.1-20261230-160345` (`114/114` files in `src/`, `tests/`, and `docs/` verified byte-identical via `diff -rq`, preserving all four prior backups), and all four findings were corrected:

### 9.1 Fixes Applied
1. **Multi-tab draft isolation (Issue 1):**
   - Each browser tab now generates a stable per-tab `sessionId` stored in `sessionStorage` (`orbit.sessionId.v1`).
   - Server drafts are stored per session under `<state>/<vaultHash>/drafts/<noteHash>/<sessionId>.md` + `<sessionId>.meta.json` (and `localStorage` drafts are keyed by `orbit.draft.v2:<vaultKey>:<sessionId>:<noteId>`).
   - `saveNote()`, `clearDraft()`, and `rescueDraft()` only operate on the calling session's own `sessionId`; Tab B saving a note (or clearing its own draft) never clears or overwrites Tab A's recoverable draft.
2. **Large multiline draft recovery & unreadable-draft reporting (Issue 2):**
   - Draft Markdown content is now written verbatim as raw UTF-8 to `<sessionId>.md` (zero JSON escaping expansion), while small metadata (`id`, `sessionId`, `baseVersion`, `savedAt`, `contentDigest`) lives in `<sessionId>.meta.json`.
   - A `6,600,000`-byte multiline draft (`"ab\n".repeat(2_200_000)`) now stays exactly `6,600,000` bytes on disk (well within the preserved `8 MiB` Markdown file safety limit) and recovers cleanly via `getDraft()`, `listDrafts()`, and `POST /api/vault`.
   - `listDrafts()` counts unreadable/corrupted/checksum-mismatched draft files in `unreadableCount`, `getDraft()` throws a `VaultError` rather than returning `null` when unreadable drafts exist, and `NoteDrawer` displays a visible alert banner (`draftLoadError`) instead of silently treating an unreadable draft as nonexistent.
3. **Stale draft restoration & read-only discard lock (Issue 3):**
   - `OrbitContext` compares `recoveredDraft.baseVersion` against `selectedNote.version` (and conservatively treats drafts lacking `baseVersion` as stale).
   - When the disk note changed after the draft checkpoint, `NoteDrawer` warns explicitly, promotes **Save draft as copy** as the primary action, and clicking **Review in conflict mode** opens the draft directly into `activeConflict` mode with autosave paused and direct overwrites blocked until the user explicitly chooses **Save as copy** or **Load external**.
   - In Read-only mode (`!writable`), `discardRecoveredDraft()` refuses to delete either server or `localStorage` drafts, and `NoteDrawer` hides all mutating recovery buttons (including **Discard draft**), displaying `Read-only · Draft preserved`.
4. **Backup documentation wildcard removal:**
   - Replaced the wildcard `ditto ~/Orbit-Vault-Backups/vault-backup-*` command in Section 7 with an explicit, verified `$backup_dir` variable checked via `test -d` and `diff -qr`.

### 9.2 Phase 4.2.1 Verification Results
- **`npm test`:** **31/31 passed** (`2.67 s`), including 3 new Phase 4.2.1 suites covering Tab A/Tab B draft isolation, `6,600,000`-byte `"ab\n".repeat(2_200_000)` raw draft round-trip and `> 8 MiB` rejection, corrupted draft metadata error surfacing, and `POST /api/vault` end-to-end 6.6 MB `draftSave`/`draftList`.
- **`npm run typecheck` / `npm run lint` / `npm run build`:** All passed with 0 errors/warnings (`First Load JS 158 kB`).
- **Phase 4.2.1 multi-tab browser test:** Passed simultaneous Tab A/Tab B draft isolation, Tab A crash/reload stale-draft conflict mode (verified disk stayed untouched across 3,000 ms > 2,600 ms autosave, then `Save as copy` preserved both versions), Read-only mode blocking `Discard draft` while keeping server + `localStorage` drafts intact, and visible alert banner on corrupted draft metadata.
- **Phase 4.2 durability & visual check + `tests/browser.cjs`:** All 11 checks passed with zero console/page errors.

### 9.3 Remaining Unresolved Risks
- Uncommitted keystrokes in another native editor's memory buffer (e.g. Obsidian before disk flush) still cannot be detected by any filesystem check; use one editor per note.
- No cross-process file lock exists for the final microsecond between pre-rename version check and `rename(2)`.
- If a user edits a large note (`> 3.5M` chars) and the local server stops before `draftSave` completes, `localStorage` cannot mirror drafts above its browser quota (~5 MiB).
- Drafts and history in `<state>` remain plaintext and accumulate until manually pruned or discarded; per-tab drafts from abandoned sessions remain in `<state>/drafts/` until recovered or discarded by the user.

---

## 10. Phase 4.2.2 — Browser Session Isolation (`window.open` / Duplicated Tabs)

Codex reproduced one remaining edge case in Phase 4.2.1: opening a second Orbit window via `window.open(location.href, "_blank")` (or browser "Duplicate Tab") cloned the opener's `sessionStorage`, causing both live windows to share the same `orbit.sessionId.v1` and overwrite each other's checkpoints.

- **Pre-edit safety backup:** `../orbit-backups/orbit-pre-phase4.2.2-20261230-162824` (`114/114` files in `src/`, `tests/`, and `docs/` verified byte-for-byte via `diff -rq`; all five prior backups preserved).

### 10.1 Root Cause & Fix
- **Root cause:** Storing the editing session ID in `sessionStorage` leaks the identical ID into child windows opened via `window.open()` and duplicated browser tabs per the HTML specification.
- **Fix ([OrbitContext.tsx](../src/context/OrbitContext.tsx), [NoteDrawer.tsx](../src/components/editor/NoteDrawer.tsx)):**
  - Removed `sessionStorage` session-ID reuse completely and replaced it with a fresh in-memory per-window `WINDOW_SESSION_ID` (`crypto.randomUUID()` initialized once per document/module realm). Every independent tab, `window.open` child window, duplicated tab, and refreshed page is guaranteed a distinct live session ID synchronously with zero cross-tab negotiation races.
  - Refresh and crash recovery remain intact because `listDrafts()` and `readLocalDraftsForNote()` discover all per-session drafts for the opened note. Restoring a draft records its originating `sessionId` so committing or discarding that specific restored draft cleans it up cleanly without touching any other session's drafts. When multiple drafts exist for a note, `NoteDrawer` displays `(1 of N drafts)`.
- **Fail-fast backup commands:** Updated Section 7 so every backup and test-copy command chains with `&&`, stopping immediately on any failure and never printing a verification message after a failed copy or `diff -qr`.

### 10.2 Phase 4.2.2 Verification Results
- **Permanent browser regression test ([tests/browser.cjs](../tests/browser.cjs)):** Added a dedicated `window.open(location.href, "_blank")` block verifying:
  - Window A (`"draft from A ខ្មែរ"`) and Window B opened via `window.open` (`"draft from B"`) write distinct server draft files and distinct `localStorage` keys simultaneously.
  - Saving Window B clears only Window B's draft while Window A's draft survives.
  - Reloading Window A surfaces the stale-draft warning, **Review in conflict mode** pauses autosave (verified across 3,000 ms > 2,600 ms debounce), and **Save as copy** preserves both versions on disk.
  - Non-stale refresh recovery restores cleanly, saves to disk, and clears the restored draft.
  - Read-only restart preserves drafts (`Read-only · Draft preserved`) and never offers **Discard draft**.
- **`npm test`:** **31/31 passed** (`2.31 s`).
- **`npm run typecheck` / `npm run lint` / `npm run build`:** All passed with 0 errors/warnings (`First Load JS 158 kB`).
- **`tests/browser.cjs` (all 7 blocks including `window.open`) + Phase 4.2.1 multi-tab/read-only/corrupt-draft browser check:** All passed with 0 page errors.
