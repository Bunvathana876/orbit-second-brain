"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  FilePlus2,
  RefreshCw,
  RotateCcw,
  Shield,
  X,
} from "lucide-react";
import { useOrbit, useUnsavedWarning } from "@/context/OrbitContext";
import { folderColor, TOP_FOLDERS } from "@/lib/markdown/parser";
import { weeklyReview } from "@/lib/markdown/weekly";
import { defaultRepository } from "@/lib/vault/http";

function readCapture(key: string): string[] | false | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return null;
    const fields: unknown = JSON.parse(raw);
    if (Array.isArray(fields) && fields.length === 4 && fields.every(v => typeof v === "string"))
      return fields as string[];
  } catch {
    // Keep the existing entry intact if storage is unavailable or corrupt.
  }
  return false;
}

function NewNoteDialog({ createdFolders }: { createdFolders: string[] }) {
  const {
    index,
    showToast,
    newNotePrefillTitle: prefillTitle,
    newNotePrefillFolder: prefillFolder,
    closeNewNoteModal,
    createNewNote,
  } = useOrbit();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const key = "orbit.capture.v1:" + (defaultRepository.kind === "filesystem"
    ? defaultRepository.getVaultKey()
    : "browser-demo");
  const [stored] = useState(() => readCapture(key));
  const [title, setTitle] = useState(stored ? stored[0] : prefillTitle);
  const [folder, setFolder] = useState(stored ? stored[1] : prefillFolder);
  const [tagsInput, setTagsInput] = useState(stored ? stored[2] : "");
  const [bodyInput, setBodyInput] = useState(stored ? stored[3] : "");
  const [failure, setFailure] = useState("");
  const [working, setWorking] = useState(false);
  const [storageError, setStorageError] = useState(stored === false);
  const hasCapture = !!stored || title !== prefillTitle || folder !== prefillFolder || !!tagsInput || !!bodyInput;
  const touched = useRef(false);

  useEffect(() => {
    if (stored === false || (!hasCapture && !touched.current)) return;
    touched.current = true;
    try {
      sessionStorage.setItem(key, JSON.stringify([title, folder, tagsInput, bodyInput]));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [bodyInput, folder, hasCapture, key, stored, tagsInput, title]);

  function clearCapture() {
    if (stored === false) return;
    try {
      sessionStorage.removeItem(key);
    } catch {
      showToast("Could not clear the saved form in this tab.");
    }
  }

  function cancel() {
    if (working || (hasCapture && !window.confirm("Discard this new note?"))) return;
    clearCapture();
    closeNewNoteModal();
  }
  useUnsavedWarning(hasCapture);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || working) return;
    setWorking(true);
    setFailure("");
    try {
      await createNewNote({
        title: title.trim(),
        folder,
        tags: tagsInput
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        body: bodyInput,
      });
      clearCapture();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Vault operation failed."
      );
    } finally {
      setWorking(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      aria-labelledby="orbit-new-note-title"
      className="m-auto max-h-[calc(100dvh-1.5rem)] w-[520px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl bg-orbit-panel p-0 text-orbit-text ring-1 ring-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      {failure && (
        <p role="alert" className="text-sm text-orbit-resources">
          {failure}
        </p>
      )}
      <form
        onSubmit={(e) => void handleCreateSubmit(e)}
        className="p-5 space-y-4"
      >
        <fieldset disabled={working} className="min-w-0 space-y-4">
          <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
            <h1
              id="orbit-new-note-title"
              className="flex items-center gap-2 text-[15.5px] font-medium text-orbit-ivory"
            >
              <FilePlus2
                className="h-4 w-4 text-orbit-accent"
                strokeWidth={1.6}
              />
              Create new note star
            </h1>
            <button
              type="button"
              disabled={working}
              onClick={cancel}
              aria-label="Close new note dialog"
              className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>

          <p role="status" className="text-xs text-orbit-secondary">
            {storageError
              ? "Form recovery unavailable. Keep this tab open."
              : (stored ? "Form restored. " : "") +
                "Unfinished forms stay in this tab’s session storage. Reopen New note after a reload. Closing the tab can erase the form."}
          </p>
          <div>
            <label
              htmlFor="new-note-title-input"
              className="mb-1 block text-[12px] text-orbit-secondary"
            >
              Note title (English or Khmer UTF-8)
            </label>
            <input
              id="new-note-title-input"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Distributed Locking"
              className="h-9 w-full rounded-lg bg-orbit-elevated px-3 text-[13.5px] text-orbit-ivory ring-1 ring-white/[0.09] placeholder:text-orbit-muted focus:outline-none focus:ring-2 focus:ring-orbit-accent"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="new-note-folder-select"
                className="mb-1 block text-[12px] text-orbit-secondary"
              >
                Folder or new nested path
              </label>
              <div className="relative flex items-center">
                <span
                  className="pointer-events-none absolute left-3 h-2 w-2 rounded-full"
                  style={{ backgroundColor: folderColor(folder) }}
                />
                <input
                  list="folder-options"
                  placeholder="Folder/Subfolder or /"
                  required
                  id="new-note-folder-select"
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                  className="h-9 w-full rounded-lg bg-orbit-elevated pl-7 pr-3 text-[13px] text-orbit-ivory ring-1 ring-white/[0.09] focus:outline-none focus:ring-2 focus:ring-orbit-accent"
                />
                <datalist id="folder-options">
                  {[
                    ...new Set([
                      "/",
                      ...Object.keys(index.folderCounts),
                      ...createdFolders,
                      ...TOP_FOLDERS,
                    ]),
                  ].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label
                htmlFor="new-note-tags-input"
                className="mb-1 block text-[12px] text-orbit-secondary"
              >
                Tags (comma separated)
              </label>
              <input
                id="new-note-tags-input"
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="realtime, architecture"
                className="h-9 w-full rounded-lg bg-orbit-elevated px-3 font-mono text-[12.5px] text-orbit-ivory ring-1 ring-white/[0.09] placeholder:text-orbit-muted focus:outline-none focus:ring-2 focus:ring-orbit-accent"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="new-note-body-textarea"
              className="mb-1 block text-[12px] text-orbit-secondary"
            >
              Initial Markdown & [[WikiLinks]]
            </label>
            <textarea
              id="new-note-body-textarea"
              rows={5}
              value={bodyInput}
              onChange={(e) => setBodyInput(e.target.value)}
              placeholder="Connect ideas immediately using [[NovaChat]] or [[PostgreSQL]]..."
              className="w-full rounded-xl bg-orbit-elevated p-3 font-mono text-[12.5px] leading-relaxed text-orbit-ivory ring-1 ring-white/[0.09] placeholder:text-orbit-muted focus:outline-none focus:ring-2 focus:ring-orbit-accent"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={working}
              onClick={cancel}
              className="h-8 rounded-lg px-3 text-[13px] text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-text"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={working}
              className="h-8 rounded-lg bg-orbit-accent px-4 text-[13px] font-medium text-orbit-void hover:bg-orbit-ivory active:scale-95"
            >
              Create note
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}

export function WorkspaceModals() {
  const {
    storageLabel,
    index, isDirty, createNewNote, openNoteInDrawer,
    preferences,
    updatePreferences,
    writable,
    datasetScale,
    showToast,
    newNoteOpen,
    settingsOpen,
    unsavedPrompt,
    busy,
    discardAndContinue,
    selectedNote,
    setSettingsOpen,
    resetDemoVault,
    simulateExternalEdit,
    dismissUnsavedPrompt,
    saveActiveNote,
    registerRecoveredNote,
    toastMessage,
  } = useOrbit();

  const disk =
    defaultRepository.kind === "filesystem" ? defaultRepository : null;
  const [failure, setFailure] = useState("");
  const review = settingsOpen ? weeklyReview(index.notes, preferences.journalFolder) : null;
  const [usage, setUsage] = useState("");
  const [history, setHistory] = useState<string[] | null>(null);
  const [working, setWorking] = useState(false);
  const [newFolder, setNewFolder] = useState("");
  const [createdFolders, setCreatedFolders] = useState<string[]>([]);

  useEffect(() => {
    setFailure("");
    setHistory(null);
    setUsage("");
  }, [newNoteOpen, settingsOpen, selectedNote?.id]);

  async function run(action: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setFailure("");
    try {
      await action();
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Vault operation failed."
      );
    } finally {
      setWorking(false);
    }
  }

  // --- Settings Modal ---
  const settingsDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = settingsDialogRef.current;
    if (!d) return;
    if (settingsOpen) {
      if (!d.open) d.showModal();
    } else if (d.open) {
      d.close();
    }
  }, [settingsOpen]);

  useEffect(() => {
    const d = settingsDialogRef.current;
    if (!d) return;
    const onClose = () => {
      if (!d.open) setSettingsOpen(false);
    };
    d.addEventListener("close", onClose);
    return () => d.removeEventListener("close", onClose);
  }, [setSettingsOpen]);

  // --- Unsaved Changes Modal ---
  const unsavedDialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = unsavedDialogRef.current;
    if (!d) return;
    if (unsavedPrompt) {
      if (!d.open) d.showModal();
    } else if (d.open) {
      d.close();
    }
  }, [unsavedPrompt]);

  return (
    <>
      {/* 1. CREATE NEW NOTE DIALOG (mounted fresh on open so initial state commits before showModal) */}
      {newNoteOpen && <NewNoteDialog createdFolders={createdFolders} />}

      {/* 2. VAULT SETTINGS & DEMO CONTROLS DIALOG */}
      <dialog
        ref={settingsDialogRef}
        aria-labelledby="orbit-vault-settings-title"
        className="m-auto max-h-[calc(100dvh-1.5rem)] w-[500px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl bg-orbit-panel p-5 text-orbit-text ring-1 ring-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <h1
            id="orbit-vault-settings-title"
            className="flex items-center gap-2 text-[15.5px] font-medium text-orbit-ivory"
          >
            <Shield
              className="h-4 w-4 text-orbit-university"
              strokeWidth={1.6}
            />
            Vault settings & safety
          </h1>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Close vault settings"
            className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-[13px]">
          <div className="rounded-xl bg-orbit-elevated/70 p-3.5 ring-1 ring-white/[0.07]">
            <div className="font-medium text-orbit-ivory">
              Active storage · {storageLabel}
            </div>
            <p className="mt-1 leading-relaxed text-orbit-secondary">
              {disk
                ? "Markdown files on this Mac. Orbit checks for external changes every 3.5 seconds while visible."
                : "This browser demo saves changes in local storage."}
              {disk &&
                writable &&
                " Edits autosave. Recovery creates a separate file."}
            </p>
            {disk && (
              <div className="mt-2 space-y-1 text-xs">
                <button
                  className="text-orbit-accent underline"
                  disabled={working}
                  onClick={() => void run(async () => {
                    setUsage("");
                    const { revisions, drafts, bytes } = await disk.storageUsage();
                    setUsage(`${revisions} revisions · ${drafts} drafts · ${Math.ceil(bytes / 1024)} KiB`);
                  })}
                >
                  Check recovery storage
                </button>
                <p role="status">{usage}</p>
                <p>History and drafts are plaintext. Stop Orbit and back up the full state folder separately from your vault. Verify both copies.</p>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-orbit-elevated/45 p-3.5 ring-1 ring-white/[0.06] space-y-2">
            <div className="text-[12px] font-medium text-orbit-secondary">
              Keyboard shortcuts
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11.5px] text-orbit-muted">
              <span>⌘K — Global search</span>
              <span>⌥⌘N — New note</span>
              <span>⇧⌘D — Open Today note</span>
              <span>⌘B — Toggle sidebar</span>
              <span>⌘S — Save open note</span>
              <span>Esc — Dismiss modal</span>
            </div>
          </div>

          {settingsOpen && (
            <details className="rounded-xl bg-orbit-elevated p-3">
              <summary className="cursor-pointer">Daily notes</summary>
              <form className="mt-3 space-y-2" onSubmit={e => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const journalFolder = String(form.get("folder"));
                if (journalFolder !== "/" && journalFolder.split("/").some(part =>
                  !part || part.startsWith(".") || part !== part.trim() || /[:\\]/.test(part) ||
                  new TextEncoder().encode(part).length > 255)) {
                  setFailure("Choose a visible folder path like Journal/Daily or / for the root.");
                  return;
                }
                updatePreferences({ journalFolder, dailyTemplate: String(form.get("template")) });
                setSettingsOpen(false);
              }}>
                <label className="block">Journal folder
                  <input required name="folder" defaultValue={preferences.journalFolder} className="block w-full rounded bg-orbit-panel p-2"/>
                </label>
                <label className="block">Daily template
                  <textarea name="template" rows={4} maxLength={16000} defaultValue={preferences.dailyTemplate}
                    className="block w-full rounded bg-orbit-panel p-2 font-mono" />
                </label>
                <p>Use {"{{date}}"} for the local date. Leave blank for the default. Only new notes use this template.</p>
                <button type="submit" className="text-orbit-accent">Save daily settings</button>
              </form>
            </details>
          )}
          {review && (
            <details className="rounded-xl bg-orbit-elevated p-3">
              <summary className="cursor-pointer">Weekly review · {review.title}</summary>
              {!review.days.length && <p>No daily notes in this journal for Monday through Sunday.</p>}
              {review.days.map(({ note, items }) => (
                <div key={note.id} className="mt-2">
                  <button className="text-orbit-accent" onClick={() => {
                    setSettingsOpen(false);
                    openNoteInDrawer(note.id, "read");
                  }}>{note.title}</button>
                  {items.map((item, i) => (
                    <button key={i} className="block break-all text-left text-xs" onClick={() => {
                      setSettingsOpen(false);
                      openNoteInDrawer(note.id, "read");
                    }}>{item} ↗</button>
                  ))}
                </div>
              ))}
              {writable && datasetScale === "demo" && review.days.length > 0 && (
                <button className="mt-3 text-orbit-accent disabled:opacity-50" disabled={working || isDirty}
                  onClick={() => {
                    if (!window.confirm("Create this review or open the existing review unchanged?")) return;
                    void run(async () => {
                      await createNewNote({ title: review.title, folder: preferences.journalFolder,
                        tags: ["weekly"], body: review.body, openExisting: true });
                      setSettingsOpen(false);
                    });
                  }}>Create or open review</button>
              )}
            </details>
          )}
          {failure && (
            <p role="alert" className="text-orbit-resources">
              {failure}
            </p>
          )}
          {disk && datasetScale === "demo" && (
            <div className="space-y-3">
              {writable && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await disk.createFolder(newFolder);
                      setCreatedFolders((prev) => [...prev, newFolder]);
                      setNewFolder("");
                      setSettingsOpen(false);
                      showToast("Folder ready. Choose it in New note.");
                    });
                  }}
                >
                  <input
                    aria-label="New folder path"
                    placeholder="Folder/Subfolder"
                    required
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    className="min-w-0 flex-1 rounded bg-orbit-elevated p-2"
                  />
                  <button disabled={working} className="text-orbit-accent">
                    Create folder
                  </button>
                </form>
              )}
              {selectedNote ? (
                <div className="max-h-40 space-y-2 overflow-auto">
                  <button
                    disabled={working}
                    className="text-orbit-accent"
                    onClick={() =>
                      void run(async () =>
                        setHistory(await disk.history(selectedNote.id))
                      )
                    }
                  >
                    Version history · {selectedNote.title}
                  </button>
                  {history?.length === 0 && (
                    <p>No previous versions saved by Orbit.</p>
                  )}
                  {history?.map((revision) => (
                    <button
                      key={revision}
                      disabled={working || !writable}
                      className="block rounded bg-orbit-elevated p-2 disabled:opacity-60"
                      onClick={() =>
                        void run(async () => {
                          const copy = await disk.recover(
                            selectedNote.id,
                            revision
                          );
                          registerRecoveredNote(copy);
                          setSettingsOpen(false);
                          showToast(`Restored as ${copy.path}`);
                        })
                      }
                    >
                      {revision
                        .slice(0, 23)
                        .replace(/T(\d+)-(\d+)-/, " $1:$2:")}{" "}
                      UTC · {revision.includes("-unsaved-") && "Unsaved · "}
                      {writable ? "Recover as copy" : "Read-only"}
                    </button>
                  ))}
                </div>
              ) : (
                <p>Select a note to view its version history.</p>
              )}
            </div>
          )}
          {!disk && (
            <div className="space-y-2 border-t border-white/[0.07] pt-3">
              <div className="text-[12px] font-medium text-orbit-secondary">
                Verification & recovery utilities
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      await simulateExternalEdit();
                      setSettingsOpen(false);
                    })
                  }
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-orbit-elevated px-3 text-[12.5px] text-orbit-text ring-1 ring-white/[0.09] hover:bg-orbit-hover"
                >
                  <RefreshCw
                    className="h-3.5 w-3.5 text-orbit-development"
                    strokeWidth={1.5}
                  />
                  Simulate external Obsidian edit
                  {selectedNote ? ` (${selectedNote.title})` : ""}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      if (
                        !window.confirm(
                          "Replace all browser demo edits with the original sample notes?"
                        )
                      )
                        return;
                      await resetDemoVault();
                      setSettingsOpen(false);
                    })
                  }
                  className="flex h-8 items-center gap-1.5 rounded-lg bg-orbit-resources/15 px-3 text-[12.5px] text-orbit-resources ring-1 ring-orbit-resources/35 hover:bg-orbit-resources/25"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Reset Demo Vault
                </button>
              </div>
            </div>
          )}
        </div>
      </dialog>

      {/* 3. UNSAVED CHANGES GUARD DIALOG */}
      <dialog
        ref={unsavedDialogRef}
        aria-labelledby="orbit-unsaved-title"
        aria-describedby="orbit-unsaved-desc"
        onCancel={(e) => {
          e.preventDefault();
          if (!busy) dismissUnsavedPrompt();
        }}
        className="m-auto w-[420px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-orbit-panel p-5 text-orbit-text ring-1 ring-white/[0.14] shadow-[0_24px_64px_rgba(0,0,0,0.85)] backdrop:bg-black/65"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-orbit-accent"
            strokeWidth={1.6}
          />
          <div>
            <h1
              id="orbit-unsaved-title"
              className="text-[15px] font-medium text-orbit-ivory"
            >
              Unsaved Markdown changes
            </h1>
            <p
              id="orbit-unsaved-desc"
              className="mt-1 text-[13px] leading-relaxed text-orbit-secondary"
            >
              You have unsaved edits in{" "}
              <strong className="font-medium text-orbit-ivory">
                {selectedNote?.title}
              </strong>
              . Save before you{" "}
              {unsavedPrompt?.pendingActionLabel ?? "continue"}?
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={discardAndContinue}
            className="min-h-8 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12.5px] text-orbit-resources hover:bg-orbit-resources/15"
          >
            Discard edits
          </button>
          <button
            type="button"
            autoFocus
            disabled={busy}
            onClick={dismissUnsavedPrompt}
            className="min-h-8 whitespace-nowrap rounded-lg bg-orbit-elevated px-3 py-1.5 text-[12.5px] text-orbit-ivory ring-1 ring-white/[0.1] hover:bg-orbit-hover"
          >
            Keep editing
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              const ok = await saveActiveNote();
              if (ok) {
                unsavedPrompt?.proceed();
              } else {
                dismissUnsavedPrompt();
              }
            }}
            className="min-h-8 whitespace-nowrap rounded-lg bg-orbit-accent px-3.5 py-1.5 text-[12.5px] font-medium text-orbit-void hover:bg-orbit-ivory"
          >
            Save & continue
          </button>
        </div>
      </dialog>

      {/* CENTRAL POLITE LIVE REGION & TOAST */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed bottom-14 right-4 z-50"
      >
        {toastMessage && (
          <div className="rounded-xl bg-orbit-elevated/95 px-3.5 py-2 text-[12.5px] text-orbit-ivory ring-1 ring-white/[0.12] shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md">
            {toastMessage}
          </div>
        )}
      </div>
    </>
  );
}
