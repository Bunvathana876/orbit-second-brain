# Start Orbit on your Mac

Use the **demo** or a disposable copy. Keep your personal vault disconnected during testing. Orbit and Obsidian can both hold edits in memory. Edit a given note in just one app at a time.

## 1. Start the disk demo

1. Open Terminal. In Finder, locate the **local** Orbit folder containing `package.json` and `src`. Type `cd ` with a space, drag the folder into Terminal, then press Return.
2. Run `node -v` and `npm -v`. Use Node.js 24 with npm. If either command is missing, install Node 24 and reopen Terminal.
3. Use a fresh Terminal window. Check that you have no vault overrides in the project’s local environment files or your shell. The supplied `.env.example` is inactive. If the project is already configured for a private folder, use the explicit test setup in section 4 instead.
4. Install once, build and start.

```sh
npm ci
unset ORBIT_VAULT_PATH ORBIT_ALLOW_WRITES
export ORBIT_DATA_DIR="$(mktemp -d)/state" NEXT_PUBLIC_ORBIT_BROWSER_DEMO=0
npm run build
npm start
```

5. Open [Orbit on this Mac](http://127.0.0.1:3000) in Chrome. Check **Disk demo** in the sidebar. The first run creates 22 sample notes in `$ORBIT_DATA_DIR/demo`. The temporary directory can be cleared by macOS. No cloud account or AI subscription is needed.
6. Leave Terminal open. After saving, close the tab and press Control+C in Terminal to stop Orbit. Restart in the same shell with `npm start` to reuse that demo. Rebuild after changing the app.

## 2. Try a note

1. Choose **Today**. Add `I learned about [[NovaChat]] today. សួស្តី`. Press Command+S. Wait for **Unsaved** and **Saving…** to disappear. Check for errors before closing.
2. Choose **Read** and follow the link. Scroll down to **Backlinks** to go back. Today uses your Mac’s date and the `Journal` folder.
3. Choose **New note** to capture an idea. Enter a folder such as `Projects/Ideas`. Use `/` for the vault root. Choose **Create note** before leaving the dialog.
4. Press Command+K. Type a title, English or Khmer text, or a tag. Filter by folder. Use the arrow keys and Return to open a result. Click the star to add it to **Starred**.
5. Try **Black hole**, **Galaxy** and **Graph**. Drag the map, scroll to zoom, click a star and choose **Open note**. Use **Recenter** if you get lost. **Graph** shows actual note connections. The other views also use decorative lines.
6. Use **List view** for a keyboard-friendly table. A narrow window starts here. Use the upper-left sidebar button for Today and New note. Command+B toggles the sidebar.

## 3. Ask an agent only if you want to

Open a saved note and choose **Ask an agent**. Choose **AGY** for planning, **Codex** for practice, or **Claude Code** for review if available. You can skip this feature completely.

Select only the paragraphs you want to share. Edit the instructions and read the entire preview. **Copy reviewed prompt** copies it locally. You decide whether to paste it into an external tool. Remove sensitive details first. Paste the answer into Orbit, review it, and choose **Save as linked draft**. Look in `AI Lab/Drafts`. Clear the response box before changing agent or source.

## 4. Try Obsidian safely

Stop Orbit. From the project folder, use a disposable test folder in a single Terminal window.

```sh
trial="$(mktemp -d)"
mkdir -p "$trial/notes/Ideas"
printf '# Start\n\n[[Ideas/Practice|Practice]]\n' > "$trial/notes/Start.md"
printf '# Practice\n\nសួស្តី [[Start]]\n' > "$trial/notes/Ideas/Practice.md"
export ORBIT_VAULT_PATH="$trial/notes"
export ORBIT_DATA_DIR="$trial/state"
printf 'Open this test folder in Obsidian — %s\n' "$ORBIT_VAULT_PATH"
ORBIT_ALLOW_WRITES=0 npm start
```

1. Reload Orbit. Check **Read-only**, two notes and one connection. In Obsidian use **Open folder as vault** with the printed folder. Leave community plugins off.
2. Change Practice in Obsidian. Wait for Orbit to display it. The visible page checks for changes every 3.5 seconds.
3. Stop the server. In the same window run `ORBIT_ALLOW_WRITES=1 npm start`. Reload and check **Local vault**. Edit a different note in Orbit, save and check the file in Obsidian.
4. For a larger test, first [make and verify a backup](docs/BACKUP-RECOVERY.md). Point `ORBIT_VAULT_PATH` at a separate, restored test copy outside the project. Start read-only again. Keep the original disconnected.
5. Stop the server, then run `unset ORBIT_VAULT_PATH ORBIT_DATA_DIR ORBIT_ALLOW_WRITES`. Close old Orbit tabs. Temporary files may be erased by macOS.

## 5. Back up and recover

Quit both apps after saving. Copy the whole notes folder and Orbit state folder to a separate protected drive. Check that a restored copy opens. See [backup and recovery](docs/BACKUP-RECOVERY.md) for exact steps.

If a file changes underneath you, choose **Save as copy**. If you closed too early, select the original note, click the storage label at the bottom of the sidebar, and check **Version history** for an **Unsaved** entry. Choose **Recover as copy**. An exit snapshot is never guaranteed. Save explicitly before leaving.

See [the review](docs/FINAL-REVIEW.md) and [known limitations](docs/KNOWN-LIMITATIONS.md) before using other data.
