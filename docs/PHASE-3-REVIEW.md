# Independent review for Claude Code

Work from this local workspace with new temporary data only. Follow [AGENTS.md](../AGENTS.md), [the handoff](HANDOFF.md) and [the two-note setup](OBSIDIAN-SETUP.md). Keep the current implementation and screenshots. Record each result as pass, fail or unverified, with reproduction steps and hardware.

## First priority — prevent data loss

1. Repeat the tests, type check, lint and production build. Compare file contents before and after opening, editing, saving and restarting. Include Khmer, emoji, BOM, CRLF, trailing spaces, custom YAML and code fences.
2. Open the disposable folder in native Obsidian with plugins disabled. Try changes from both applications, rename and delete a note during typing, and exercise an external save while Orbit saves. Confirm conflicts retain both texts. Compare byte content, not only timestamps.
3. Open two tabs. Delay responses and save rapidly. Try switching notes during a pending save, undoing an edit during autosave, and closing during a conflict. Verify **Save as copy**, intentional discard and **Recover as copy**. Repeat on a full or unwritable disposable disk if available.
4. Test read-only mode, root switching with an old tab, hidden files, symlinks, hard links, same-name paths and an invalid UTF-8 file. Confirm a rejected write has no effect on the original. Check that server errors omit note text and absolute paths.
5. Confirm the loopback listener, same-origin checks, and manual clipboard behavior. Inspect browser network requests while opening hostile text, HTML, embeds and pasted AI content. Check operation with external connectivity disabled while loopback remains available.

## Workflow and visual regression

- Repeat the daily-use path in the [Mac guide](../START-HERE.md). Add `[[NovaChat]]` to Today, inspect the graph, follow a backlink, save two reviewed drafts and verify them after restart.
- Exercise AGY, Codex and Claude Code separately using synthetic prompts and responses. Check excerpt selection after changing the source note, a denied clipboard permission, task edits, duplicate drafts and draft attribution. Do not send content to external tools.
- Test folder filters, ambiguous titles, aliases, local and remote headings, missing note creation, Khmer search, recent notes, favorites and preferences. Check code examples remain excluded from the link graph.
- Inspect Black hole, Galaxy presets, Graph and the reader at 1440×900, 1280×800 and 390×844. Include no WebGL, keyboard-only operation, reduced motion and hidden tabs. Check camera preservation, label collisions, focus and click targets.
- Rerun the benchmark and compare against [Phase 2 results](TEST-RESULTS.md). Measure sustained dragging, zoom, transitions, memory and input latency on a Retina screen with 5,000 files and many folders. Distinguish layout time from steady frame rate.

## Deliverables

Write `docs/QA.md` and `START-HERE.md` as requested in the original plan. Record reproducible defects, fixes, regression tests, remaining risks and a readiness verdict. Leave personal-vault access and publication decisions to the owner.
