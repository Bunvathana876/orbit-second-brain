"use client";

import React, { useMemo, useRef } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  BookOpen,
  Code,
  Columns2,
  Edit3,
  Link2,
  Maximize2,
  Minimize2,
  Save,
  Star,
  Tag,
  X,
} from "lucide-react";
import { useEditorDraft, useOrbit } from "@/context/OrbitContext";
import {
  preserveLineEndings,
  folderColor,
  parseFrontmatter,
  slugifyHeading,
} from "@/lib/markdown/parser";
import { MarkdownRenderer } from "@/components/editor/MarkdownRenderer";
import { EditorMode, IndexedNote } from "@/types/orbit";

export function NoteDrawer() {
  const {
    index, writable, copying, busy, datasetScale, storageLabel,
    favorites,
    preferences,
    selectedNote,
    drawerOpen,
    editorMode,
    isDirty,
    activeConflict,
    lastSavedText,
    recoveredDraft,
    recoveryChoices,
    selectCheckpoint,
    recoveredDraftStale,
    draftLoadError,
    closeDrawer,
    setEditorMode,
    setDraftContent,
    saveActiveNote,
    saveConflictAsCopy,
    acceptExternalConflict,
    restoreRecoveredDraft,
    saveRecoveredDraftAsCopy,
    discardRecoveredDraft,
    toggleFavorite,
    updatePreferences,
    openNoteInDrawer,
    openNewNoteModal,
    openAgentModal,
  } = useOrbit();
  const draftContent = useEditorDraft();

  const [choices, setChoices] = React.useState<{ ids: string[]; heading?: string } | null>(null);
  const versions = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLDialogElement>(null);
  const [previewSession, setPreviewSession] = React.useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const readerContainerRef = useRef<HTMLDivElement>(null);

  const drawer = useRef<HTMLElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    if (!drawerOpen) {
      if (previousFocus.current) {
        const target = previousFocus.current;
        previousFocus.current = null;
        if (target.isConnected) target.focus();
        if (document.activeElement === document.body)
          document.querySelector<HTMLButtonElement>('button[aria-label="Search"]')?.focus();
      }
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (drawer.current?.contains(document.activeElement) || document.querySelector("dialog[open]")) return;
      previousFocus.current ??= document.activeElement as HTMLElement;
      drawer.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [drawerOpen, selectedNote?.id]);

  const deferredDraft = React.useDeferredValue(draftContent);
  const showPreview =
    drawerOpen && Boolean(selectedNote) && editorMode !== "edit";
  const previewSource = editorMode === "split" ? deferredDraft : draftContent;
  const liveParsed = useMemo(() => {
    if (!showPreview || !selectedNote) return null;
    if (previewSource === selectedNote.rawContent) {
      return {
        frontmatter: selectedNote.frontmatter,
        body: selectedNote.body,
      };
    }
    return parseFrontmatter(previewSource);
  }, [previewSource, selectedNote, showPreview]);

  const [linkQuery, setLinkQuery] = React.useState<string | null>(null);
  const [highlight, setHighlight] = React.useState(0);
  const composing = useRef(false);
  const matches = useMemo(() => {
    if (linkQuery === null) return [];
    const q = linkQuery.toLowerCase().normalize();
    const results: IndexedNote[] = [];
    for (const note of index.notes) {
      if (/[#|[\]]/.test(note.path)) continue;
      if (note.search.path.includes(q) || note.search.aliases.some(a => a.normalize().includes(q)))
        results.push(note);
      if (results.length === 5) break;
    }
    return results;
  }, [index.notes, linkQuery]);

  function suggest(el: HTMLTextAreaElement) {
    const query = el.value.slice(0, el.selectionStart).match(/\[\[([^\[\]#|\r\n]*)$/)?.[1];
    setLinkQuery(composing.current ? null : query ?? null);
    setHighlight(0);
  }

  function insertLink(note: IndexedNote) {
    const el = textareaRef.current;
    if (!el || el.readOnly || linkQuery === null) return;
    const end = el.selectionStart;
    const start = end - linkQuery.length;
    if (el.value.slice(start - 2, end) !== "[[" + linkQuery) return;
    const target = note.hasDuplicateTitle
      ? (note.folder === "/" ? "/" : "") + note.path.slice(0, -3)
      : note.title;
    el.focus();
    el.setSelectionRange(start, end + (el.value.startsWith("]]", end) ? 2 : 0));
    // Native insertion keeps the completion in the textarea undo stack.
    if (!document.execCommand("insertText", false, target + "]]")) {
      el.setRangeText(target + "]]", el.selectionStart, el.selectionEnd, "end");
      setDraftContent(preserveLineEndings(draftContent, el.value));
    }
    setLinkQuery(null);
  }

  if (!drawerOpen || !selectedNote) {
    return null;
  }

  const isFav = favorites.includes(selectedNote.id);
  const isFullWidth = preferences.fullWidthReader;

  const editable = writable && !copying && datasetScale === "demo";
  const checkpoint = recoveryChoices.find(d => d.sessionId === previewSession) ?? recoveredDraft;
  const createMissing = (target: string) => {
    const lastSlash = target.lastIndexOf("/");
    openNewNoteModal(target.slice(lastSlash + 1), lastSlash < 0 ? selectedNote.folder : target.slice(0, lastSlash));
  };

  const insertSyntax = (snippet: string) => {
    if (!editable) return;
    const el = textareaRef.current;
    if (!el) {
      setDraftContent(
        preserveLineEndings(draftContent, `${draftContent}\n${snippet}`)
      );
      return;
    }
    const start = el.selectionStart ?? draftContent.length;
    const end = el.selectionEnd ?? draftContent.length;
    const selected = el.value.slice(start, end);
    const replacement =
      snippet === "[[]]"
        ? `[[${selected || "NovaChat"}]]`
        : snippet === "code"
          ? `\n\`\`\`typescript\n${selected || "// code"}\n\`\`\`\n`
          : `${snippet}${selected}`;

    const next =
      el.value.slice(0, start) + replacement + el.value.slice(end);
    setDraftContent(preserveLineEndings(draftContent, next));
    window.requestAnimationFrame(() => {
      el.focus();
      const cursor = start + replacement.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handleNavigateWikiLink = (targetId: string, heading?: string) => {
    openNoteInDrawer(targetId, "read");
    if (heading) {
      if (heading.startsWith("^")) {
        requestAnimationFrame(() => {
          const blocks = readerContainerRef.current?.querySelectorAll(`[data-block="${CSS.escape(heading)}"]`);
          if (blocks?.length === 1) blocks[0].scrollIntoView({ block: "center" });
        });
        return;
      }
      const slug = slugifyHeading(heading);
      if (!slug) return;
      window.setTimeout(() => {
        const el = readerContainerRef.current?.querySelector(`#${CSS.escape(slug)}`);
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  const renderChoices = (label: string, ids: string[], heading?: string) => (
    <button
      type="button"
      aria-haspopup="dialog"
      className="rounded bg-orbit-journal/10 px-1.5 py-0.5 text-orbit-journal hover:underline"
      onClick={() => setChoices({ ids, heading })}
    >
      {label} · {ids.length} matches
    </button>
  );

  return (
    <aside
      ref={drawer}
      aria-label={`Note reader and editor: ${selectedNote.title}`}
      className={`z-40 flex h-full shrink-0 flex-col border-l border-white/[0.08] bg-orbit-panel text-orbit-text shadow-[-16px_0_48px_rgba(0,0,0,0.55)] ${
        isFullWidth
          ? "fixed inset-0 w-full border-l-0"
          : "fixed inset-0 w-full lg:relative lg:inset-auto lg:w-[490px] xl:w-[540px]"
      }`}
    >
      {choices && (
        <dialog
          ref={(el) => { if (el && !el.open) el.showModal(); }}
          aria-label="Choose a linked note"
          onClose={event => {
            // A queued native close can arrive after Enter has reopened the chooser.
            if (!event.currentTarget.open) setChoices(null);
          }}
          className="m-auto max-h-[70dvh] w-[min(92vw,30rem)] overflow-y-auto rounded-2xl border border-orbit-border bg-orbit-panel p-5 text-orbit-text backdrop:bg-black/60"
        >
          <h2 className="font-medium">Choose a linked note</h2>
          <p className="mb-3 mt-1 text-sm text-orbit-secondary">
            Opening a note here leaves the original link unchanged.
          </p>
          {choices.ids.map((id) => {
            const note = index.notesById[id];
            return note && (
              <button
                key={id}
                type="button"
                className="block w-full break-all rounded-lg px-3 py-2 text-left text-sm hover:bg-orbit-hover"
                onClick={() => {
                  setChoices(null);
                  handleNavigateWikiLink(id, choices.heading);
                }}
              >
                {note.path}
              </button>
            );
          })}
          <form method="dialog" className="mt-3 text-right">
            <button className="px-3 py-1 text-sm text-orbit-secondary">Cancel</button>
          </form>
        </dialog>
      )}
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-2.5">
        {/* Path Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: folderColor(selectedNote.folder) }}
          />
          <span className="truncate font-mono text-[12px] text-orbit-secondary">
            {selectedNote.path}
          </span>
          {selectedNote.isDemo && (
            <span className="shrink-0 rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10px] text-orbit-muted ring-1 ring-white/[0.06]">
              Demo
            </span>
          )}
          {isDirty && (
            <span className="shrink-0 rounded bg-orbit-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-orbit-accent ring-1 ring-orbit-accent/35">
              {busy ? "Saving…" : "Unsaved"}
            </span>
          )}
        </div>

        {/* Mode & Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Read / Edit / Split Switcher */}
          <div
            role="tablist"
            aria-label="Note view mode"
            onKeyDown={(e) => {
              const order: EditorMode[] = ["read", "edit", "split"];
              const idx = order.indexOf(editorMode);
              let nextIdx: number | null = null;
              if (e.key === "ArrowRight") nextIdx = (idx + 1) % order.length;
              else if (e.key === "ArrowLeft")
                nextIdx = (idx - 1 + order.length) % order.length;
              else if (e.key === "Home") nextIdx = 0;
              else if (e.key === "End") nextIdx = order.length - 1;
              if (nextIdx !== null) {
                e.preventDefault();
                setEditorMode(order[nextIdx]);
                const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                tabs[nextIdx]?.focus();
              }
            }}
            className="flex items-center rounded-lg bg-orbit-elevated p-0.5 ring-1 ring-white/[0.07]"
          >
            {(
              [
                { id: "read", label: "Read", icon: BookOpen },
                { id: "edit", label: "Edit", icon: Edit3 },
                { id: "split", label: "Split", icon: Columns2 },
              ] as {
                id: EditorMode;
                label: string;
                icon: React.ComponentType<{
                  className?: string;
                  strokeWidth?: number;
                }>;
              }[]
            ).map((m) => {
              const Icon = m.icon;
              const active = editorMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setEditorMode(m.id)}
                  className={`flex h-6 items-center gap-1 rounded-md px-2 text-[11.5px] transition-colors ${
                    active
                      ? "bg-orbit-hover font-medium text-orbit-ivory"
                      : "text-orbit-muted hover:text-orbit-text"
                  }`}
                >
                  <Icon className="h-3 w-3" strokeWidth={1.5} />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          {isDirty && !activeConflict && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveActiveNote()}
              className="flex h-7 items-center gap-1 rounded-lg bg-orbit-accent px-2.5 text-[12px] font-medium text-orbit-void transition-transform hover:bg-orbit-ivory active:scale-95"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span>Save</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleFavorite(selectedNote.id)}
            aria-label={isFav ? "Remove from Starred" : "Add to Starred"}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-journal active:scale-95"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                isFav ? "fill-orbit-journal text-orbit-journal" : ""
              }`}
              strokeWidth={1.5}
            />
          </button>

          <button
            type="button"
            aria-label="Ask an agent"
            onClick={() => openAgentModal(undefined, selectedNote.id)}
            className="flex h-7 items-center gap-1 rounded-lg bg-orbit-elevated px-2.5 text-[12px] text-orbit-ailab ring-1 ring-orbit-ailab/30 hover:bg-orbit-hover active:scale-95"
          >
            <Bot className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="hidden sm:inline">Ask an agent</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updatePreferences({ fullWidthReader: !isFullWidth })
            }
            aria-label={
              isFullWidth ? "Exit full-width reader" : "Expand to full-width reader"
            }
            className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
          >
            {isFullWidth ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close note panel"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      {/* External Obsidian Conflict Banner */}
      {activeConflict && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-orbit-resources/35 bg-orbit-resources/12 px-4 py-2.5 text-[12.5px]"
        >
          <div className="flex items-center gap-2 text-orbit-ivory">
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-orbit-resources"
              strokeWidth={1.6}
            />
            <span>
              {activeConflict.deleted ? "Note removed externally. Save a copy to keep your edits." : "File changed externally. Save a copy to keep both versions."}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => versions.current?.showModal()}
              className="rounded-md bg-orbit-elevated px-2.5 py-1 text-orbit-ivory"
            >
              Compare versions
            </button>
            <dialog
              ref={versions}
              aria-label="Compare versions"
              className="m-auto w-[1100px] max-w-[95vw] rounded-xl bg-orbit-panel p-4 text-orbit-text backdrop:bg-black/70"
            >
              <div className="grid gap-3 md:grid-cols-3">
                {[
                  ["Last saved when opened or updated", lastSavedText],
                  ["Disk version", activeConflict.deleted ? undefined : activeConflict.externalContent],
                  ["Local edits", draftContent],
                ].map(([label, text]) => (
                  <label key={label}>
                    {label}
                    <textarea
                      readOnly
                      className="mt-1 h-[20dvh] w-full rounded bg-orbit-void p-3 font-mono md:h-[55dvh]"
                      value={text ?? ""}
                      placeholder={text === undefined ? "Unavailable or removed" : "Empty note"}
                    />
                  </label>
                ))}
              </div>
              <button type="button" className="mt-3 p-2" onClick={() => versions.current?.close()}>
                Close comparison
              </button>
            </dialog>
            <button
              type="button"
              disabled={copying}
              onClick={() => void saveConflictAsCopy()}
              className="rounded-md bg-orbit-accent px-2.5 py-1 text-[12px] font-medium text-orbit-void hover:bg-orbit-ivory"
            >
              Save as copy
            </button>
            <button
              type="button"
              onClick={acceptExternalConflict}
              className="rounded-md bg-orbit-elevated px-2.5 py-1 text-[12px] text-orbit-secondary ring-1 ring-white/[0.1] hover:text-orbit-text"
            >
              {activeConflict.deleted ? "Discard edits" : "Load external"}
            </button>
          </div>
        </div>
      )}

      {/* Unreadable Draft Warning Banner (never silently hide corrupt/unreadable recovery files) */}
      {draftLoadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-orbit-resources/35 bg-orbit-resources/12 px-4 py-2 text-[12.5px] text-orbit-ivory"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-4 w-4 shrink-0 text-orbit-resources"
              strokeWidth={1.6}
            />
            <span>{draftLoadError}</span>
          </div>
        </div>
      )}

      {/* Durable Unsaved Draft Recovery Banner (non-destructive; blocks silent overwrite on stale drafts & blocks discard in read-only mode) */}
      {!activeConflict && !isDirty && recoveredDraft?.id === selectedNote.id && checkpoint && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-[12.5px] ${
            recoveredDraftStale
              ? "border-orbit-resources/35 bg-orbit-resources/12"
              : "border-orbit-accent/35 bg-orbit-accent/10"
          }`}
        >
          <div className="flex items-center gap-2 text-orbit-ivory">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                recoveredDraftStale ? "text-orbit-resources" : "text-orbit-accent"
              }`}
              strokeWidth={1.6}
            />
            <span>
              {recoveredDraftStale ? (
                <>
                  Older unsaved draft from{" "}
                  <span className="font-mono text-[11.5px]">
                    {recoveredDraft.savedAt.slice(0, 19).replace("T", " ")} UTC
                  </span>
                  ; note changed on disk afterward. Save as copy to preserve both versions.
                </>
              ) : (
                <>
                  Unsaved draft found from{" "}
                  <span className="font-mono text-[11.5px]">
                    {recoveredDraft.savedAt.slice(0, 19).replace("T", " ")} UTC
                  </span>
                  . Disk file was not modified.
                </>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="rounded-md bg-orbit-elevated px-2.5 py-1 ring-1 ring-white/10"
              onClick={() => {
                setPreviewSession(recoveredDraft.sessionId);
                preview.current?.showModal();
              }}
            >
              Preview drafts ({recoveryChoices.length})
            </button>
            <dialog
              ref={preview}
              aria-label="Compare drafts"
              onClose={() => setPreviewSession("")}
              className="m-auto w-[900px] max-w-[95vw] rounded-xl bg-orbit-panel p-4 text-orbit-text backdrop:bg-black/70"
            >
              {previewSession && (
                <>
                  <label>
                    Checkpoint
                    <select
                      className="ml-2 rounded bg-orbit-elevated p-2"
                      value={checkpoint.sessionId}
                      onChange={e => setPreviewSession(e.target.value)}
                    >
                      {recoveryChoices.map((draft, i) => (
                        <option key={draft.sessionId} value={draft.sessionId}>
                          {i + 1} · {draft.savedAt.replace("T", " ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="my-4 grid gap-3 sm:grid-cols-2">
                    {["Saved on disk", "Draft"].map((label, i) => (
                      <label key={label}>
                        {label}
                        <textarea
                          readOnly
                          className="mt-1 h-[24dvh] w-full rounded bg-orbit-void p-3 font-mono sm:h-[50dvh]"
                          value={i ? checkpoint.rawContent : selectedNote.rawContent}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end gap-4">
                    <button type="button" onClick={() => preview.current?.close()}>Cancel</button>
                    {editable && (
                      <button
                        type="button"
                        className="rounded bg-orbit-accent px-3 py-2 text-orbit-void"
                        onClick={() => {
                          selectCheckpoint(checkpoint);
                          preview.current?.close();
                        }}
                      >
                        Select checkpoint
                      </button>
                    )}
                  </div>
                </>
              )}
            </dialog>
            {editable ? (
              <>
                {recoveredDraftStale ? (
                  <>
                    <button
                      type="button"
                      disabled={copying}
                      onClick={() => void saveRecoveredDraftAsCopy()}
                      className="rounded-md bg-orbit-accent px-2.5 py-1 text-[12px] font-medium text-orbit-void hover:bg-orbit-ivory"
                    >
                      Save draft as copy
                    </button>
                    <button
                      type="button"
                      onClick={restoreRecoveredDraft}
                      className="rounded-md bg-orbit-elevated px-2.5 py-1 text-[12px] text-orbit-ivory ring-1 ring-white/[0.1] hover:bg-orbit-hover"
                    >
                      Review in conflict mode
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={restoreRecoveredDraft}
                      className="rounded-md bg-orbit-accent px-2.5 py-1 text-[12px] font-medium text-orbit-void hover:bg-orbit-ivory"
                    >
                      Restore draft
                    </button>
                    <button
                      type="button"
                      disabled={copying}
                      onClick={() => void saveRecoveredDraftAsCopy()}
                      className="rounded-md bg-orbit-elevated px-2.5 py-1 text-[12px] text-orbit-ivory ring-1 ring-white/[0.1] hover:bg-orbit-hover"
                    >
                      Save as copy
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void discardRecoveredDraft()}
                  className="rounded-md bg-orbit-elevated px-2.5 py-1 text-[12px] text-orbit-secondary ring-1 ring-white/[0.1] hover:text-orbit-text"
                >
                  Discard draft
                </button>
              </>
            ) : (
              <span className="font-mono text-[11px] text-orbit-secondary">
                Read-only · Draft preserved
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area (Read / Edit / Split) */}
      <div
        ref={readerContainerRef}
        className={`flex-1 overflow-y-auto ${
          editorMode === "split"
            ? "grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07]"
            : ""
        }`}
      >
        {/* MARKDOWN SOURCE EDITOR PANE */}
        {(editorMode === "edit" || editorMode === "split") && (
          <div className="flex h-full min-h-[140px] sm:min-h-[240px] flex-col bg-[#0C0D14]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-1.5 text-[11.5px] text-orbit-muted">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => insertSyntax("[[]]")}
                  className="flex items-center gap-1 rounded bg-orbit-elevated px-2 py-0.5 text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-ivory"
                >
                  <Link2 className="h-3 w-3" strokeWidth={1.5} />
                  <span>[[WikiLink]]</span>
                </button>
                <button
                  type="button"
                  onClick={() => insertSyntax("\n## ")}
                  className="rounded bg-orbit-elevated px-2 py-0.5 font-mono text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-ivory"
                >
                  H2
                </button>
                <button
                  type="button"
                  onClick={() => insertSyntax("code")}
                  className="flex items-center gap-1 rounded bg-orbit-elevated px-2 py-0.5 text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-ivory"
                >
                  <Code className="h-3 w-3" strokeWidth={1.5} />
                  <span>Code</span>
                </button>
              </div>
              <span className="font-mono text-[11px]">
                {!editable ? "Read-only" : storageLabel === "Browser demo" ? "⌘S to save" : "Autosave · ⌘S"}
              </span>
            </div>

            <label htmlFor="orbit-markdown-editor" className="visually-hidden">
              Markdown source editor for {selectedNote.title}
            </label>
            <textarea
              key={selectedNote.id}
              ref={textareaRef}
              id="orbit-markdown-editor"
              data-note={selectedNote.id}
              value={draftContent}
              readOnly={!editable}
              onChange={e => {
                setDraftContent(preserveLineEndings(draftContent, e.target.value));
                suggest(e.currentTarget);
              }}
              onCompositionStart={() => { composing.current = true; setLinkQuery(null); }}
              onCompositionEnd={e => { composing.current = false; suggest(e.currentTarget); }}
              onBlur={() => setLinkQuery(null)}
              onClick={() => setLinkQuery(null)}
              aria-autocomplete="list"
              aria-controls={matches.length ? "link-options" : undefined}
              aria-activedescendant={matches[highlight] ? "link-" + highlight : undefined}
              onKeyDown={e => {
                if (e.nativeEvent.isComposing || composing.current) return;
                if (!matches.length && e.key === "Escape") {
                  e.preventDefault();
                  drawer.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
                }
                if (!matches.length) return;
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlight((highlight + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
                } else if (e.key === "Enter" && matches[highlight]) {
                  e.preventDefault();
                  insertLink(matches[highlight]);
                } else if (["Escape", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                  if (e.key === "Escape") e.preventDefault();
                  setLinkQuery(null);
                }
              }}
              spellCheck={false}
              className="w-full flex-1 resize-none bg-transparent p-4 sm:p-6 font-mono text-[13.5px] leading-[1.7] text-orbit-ivory placeholder:text-orbit-muted focus:outline-none"
              placeholder="Write UTF-8 Markdown in English or Khmer..."
            />
            {matches.length > 0 && (
              <div id="link-options" role="listbox" aria-label="Link suggestions" className="max-h-40 overflow-auto p-1 text-xs">
                {matches.map((note, i) => (
                  <button
                    type="button"
                    role="option"
                    id={"link-" + i}
                    key={note.id}
                    tabIndex={-1}
                    aria-selected={highlight === i}
                    className="block w-full truncate rounded px-3 py-1.5 text-left hover:bg-orbit-hover aria-selected:bg-orbit-elevated aria-selected:text-orbit-accent"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => insertLink(note)}
                  >
                    {note.path}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CALM READING VIEW PANE (matches 00:33-00:35 in reference/second-brain.mp4) */}
        {(editorMode === "read" || editorMode === "split") && liveParsed && (
          <div className="overflow-y-auto px-5 py-6 sm:px-8">
            <div
              className={`mx-auto ${
                isFullWidth && editorMode === "read" ? "max-w-[740px]" : "max-w-none"
              }`}
            >
              {/* Properties Metadata Box */}
              {(selectedNote.tags.length > 0 ||
                liveParsed.frontmatter.aliases.length > 0 ||
                Object.keys(liveParsed.frontmatter.properties).length > 0) && (
                <div className="mb-6 rounded-xl bg-orbit-elevated/55 p-3.5 ring-1 ring-white/[0.07]">
                  <div className="mb-2 text-[11.5px] font-medium text-orbit-muted">
                    Properties
                  </div>
                  <div className="space-y-1.5 text-[12.5px]">
                    {selectedNote.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="flex w-20 shrink-0 items-center gap-1 text-orbit-muted">
                          <Tag className="h-3 w-3" strokeWidth={1.5} />
                          tags
                        </span>
                        {selectedNote.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-orbit-panel px-2 py-0.5 font-mono text-[11px] text-orbit-secondary ring-1 ring-white/[0.06]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {liveParsed.frontmatter.aliases.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="w-20 shrink-0 text-orbit-muted">
                          aliases
                        </span>
                        {liveParsed.frontmatter.aliases.map((alias) => (
                          <span
                            key={alias}
                            className="rounded bg-orbit-panel px-2 py-0.5 text-[11.5px] text-orbit-secondary ring-1 ring-white/[0.06]"
                          >
                            {alias}
                          </span>
                        ))}
                      </div>
                    )}
                    {Object.entries(liveParsed.frontmatter.properties)
                      .filter(([key]) => !["tags", "aliases", "agent"].includes(key))
                      .map(([key, value]) => (
                        <div key={key} className="flex gap-2 break-words text-orbit-secondary">
                          <span className="w-20 shrink-0 text-orbit-muted">{key}</span>
                          <span className="min-w-0">{Array.isArray(value) ? value.join(", ") : String(value)}</span>
                        </div>
                      ))}
                    {liveParsed.frontmatter.agent && (
                      <div className="flex items-center gap-1.5">
                        <span className="w-20 shrink-0 text-orbit-muted">
                          agent
                        </span>
                        <span className="rounded bg-orbit-ailab/15 px-2 py-0.5 font-mono text-[11px] text-orbit-ailab">
                          {liveParsed.frontmatter.agent}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Rendered Safe Markdown Body */}
              <MarkdownRenderer
                body={liveParsed.body}
                outgoingLinks={selectedNote.outgoingLinks}
                index={index}
                renderChoices={renderChoices}
                onNavigateNote={handleNavigateWikiLink}
                onCreateMissingNote={createMissing}
              />

              {/* Backlinks & Outgoing Connections Section */}
              <div className="mt-10 space-y-5 border-t border-white/[0.08] pt-6">
                {/* Incoming Backlinks */}
                <div>
                  <h2 className="flex items-center gap-1.5 text-[13px] font-medium text-orbit-ivory">
                    <ArrowDownLeft
                      className="h-3.5 w-3.5 text-orbit-accent"
                      strokeWidth={1.6}
                    />
                    Backlinks ({selectedNote.backlinks.length})
                  </h2>
                  {selectedNote.backlinks.length === 0 ? (
                    <p className="mt-1.5 text-[12.5px] text-orbit-muted">
                      No other notes link to {selectedNote.title} yet
                    </p>
                  ) : (
                    <ul role="list" className="mt-2.5 space-y-2">
                      {selectedNote.backlinks.map((bl, idx) => (
                        <li key={`${bl.sourceId}-${bl.line}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => openNoteInDrawer(bl.sourceId, "read")}
                            className="w-full rounded-xl bg-orbit-elevated/60 p-3 text-left ring-1 ring-white/[0.06] transition-colors hover:bg-orbit-hover"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex items-center gap-2 text-[13px] font-medium text-orbit-ivory">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{
                                    backgroundColor:
                                      folderColor(bl.sourceFolder),
                                  }}
                                />
                                {bl.sourceTitle}
                              </span>
                              <span className="font-mono text-[10.5px] text-orbit-muted">
                                {bl.sourceFolder} · L{bl.line}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 font-mono text-[11.5px] text-orbit-secondary">
                              {bl.excerpt}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Outgoing Links */}
                {selectedNote.outgoingLinks.length > 0 && (
                  <div>
                    <h2 className="flex items-center gap-1.5 text-[13px] font-medium text-orbit-ivory">
                      <ArrowUpRight
                        className="h-3.5 w-3.5 text-orbit-development"
                        strokeWidth={1.6}
                      />
                      Outgoing links ({selectedNote.outgoingLinks.length})
                    </h2>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedNote.outgoingLinks.map((out, idx) => {
                        if (out.status === "ambiguous") {
                          return (
                            <React.Fragment key={idx}>
                              {renderChoices(out.label || out.target, out.candidateIds ?? [], out.heading)}
                            </React.Fragment>
                          );
                        }
                        if (out.targetId) {
                          const targetNote = index.notesById[out.targetId];
                          return (
                            <button
                              key={`${out.raw}-${idx}`}
                              type="button"
                              onClick={() =>
                                handleNavigateWikiLink(
                                  out.targetId!,
                                  out.heading
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-orbit-elevated px-2.5 py-1 text-[12px] text-orbit-text ring-1 ring-white/[0.07] hover:bg-orbit-hover"
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{
                                  backgroundColor:
                                    folderColor(targetNote?.folder ?? "Projects"),
                                }}
                              />
                              <span>{targetNote?.title ?? out.target}</span>
                              {out.status === "missing-heading" && (
                                <span className="font-mono text-[10px] text-orbit-journal">
                                  missing heading
                                </span>
                              )}
                            </button>
                          );
                        }

                        if (out.raw.startsWith("!")) return <span key={idx}>Unavailable embed</span>;
                        const missingName =
                          out.target.split("/").pop() ?? out.target;
                        return (
                          <button
                            key={`missing-${out.raw}-${idx}`}
                            type="button"
                            onClick={() =>
                              createMissing(out.target)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-orbit-resources/45 bg-orbit-resources/10 px-2.5 py-1 text-[12px] text-orbit-resources hover:bg-orbit-resources/20"
                          >
                            <span>+ Create &ldquo;{missingName}&rdquo;</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Quiet Bottom Metadata Bar */}
      <div className="flex items-center justify-between border-t border-white/[0.06] bg-orbit-elevated/35 px-4 py-1.5 font-mono text-[11px] tabular-nums text-orbit-muted">
        <span>
          {selectedNote.backlinks.length} backlinks ·{" "}
          {selectedNote.outgoingLinks.length} outgoing
        </span>
        <span>
          {selectedNote.wordCount} words · {draftContent.length} chars
        </span>
      </div>
    </aside>
  );
}
