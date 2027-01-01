"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Crosshair, Search, Star, X } from "lucide-react";
import { useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { searchNotes } from "@/lib/markdown/search";

export function GlobalSearchModal() {
  const {
    index,
    favorites,
    preferences: { savedSearch },
    updatePreferences,
    searchOpen,
    setSearchOpen,
    openNoteInDrawer,
    selectStar,
    toggleFocusOnNote,
  } = useOrbit();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [review, setReview] = useState(false);
  const [folder, setFolder] = useState("");
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  // Open/close native <dialog> via showModal() with zero sluggish keyboard animation
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (searchOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      setActiveIndex(0);
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (dialog.open) {
      setReview(false);
      dialog.close();
    }
  }, [searchOpen]);

  // Safari fallback for closedby="any" backdrop light-dismiss (per Modern Web Guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleNativeClose = () => {
      if (!dialog.open) setSearchOpen(false);
    };
    dialog.addEventListener("close", handleNativeClose);

    let cleanupFallback: (() => void) | undefined;
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const onClick = (event: MouseEvent) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) {
          dialog.close();
        }
      };
      dialog.addEventListener("click", onClick);
      cleanupFallback = () => dialog.removeEventListener("click", onClick);
    }

    return () => {
      dialog.removeEventListener("close", handleNativeClose);
      cleanupFallback?.();
    };
  }, [setSearchOpen]);

  const results = useMemo(() => {
    return searchOpen ? searchNotes(index.notes, query, folder, selectedTag, favorites, 25) : [];
  }, [favorites, index.notes, query, selectedTag, searchOpen, folder]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, selectedTag, folder]);

  useEffect(() => {
    if (!searchOpen) return;
    dialogRef.current?.querySelector("[aria-current=true]")?.scrollIntoView({block: "nearest"});
  }, [searchOpen, activeIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      setSearchOpen(false);
      return;
    }
    if (review || e.target !== inputRef.current) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev + 1) % results.length
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length === 0
          ? 0
          : (prev - 1 + results.length) % results.length
      );
    } else if (e.key === "Enter" && results[activeIndex]) {
      e.preventDefault();
      const chosen = results[activeIndex];
      setSearchOpen(false);
      if (e.metaKey || e.ctrlKey) {
        selectStar(chosen.id);
        toggleFocusOnNote(chosen.id);
      } else {
        openNoteInDrawer(chosen.id, "read");
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      aria-labelledby="orbit-global-search-title"
      onKeyDown={handleKeyDown}
      className="m-auto w-[600px] max-w-[calc(100vw-1.5rem)] rounded-2xl bg-orbit-panel p-0 text-orbit-text ring-1 ring-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.75)] backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      <h1 id="orbit-global-search-title" className="visually-hidden">
        Search notes across Orbit
      </h1>

      {/* Search Input Row */}
      <div className="flex items-center gap-2.5 border-b border-white/[0.08] px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-orbit-accent" strokeWidth={1.6} />
        <label htmlFor="orbit-command-input" className="visually-hidden">
          Search by title, body, folder, alias, or tag
        </label>
        <input
          ref={inputRef}
          id="orbit-command-input"
          type="search"
          value={query}
          onChange={(e) => { setReview(false); setQuery(e.target.value); }}
          placeholder="Search notes, folders, #tags, aliases, or អក្សរខ្មែរ..."
          className="w-full bg-transparent text-[14.5px] text-orbit-ivory placeholder:text-orbit-muted focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setSearchOpen(false)}
          aria-label="Close search"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>

      <div className="flex flex-wrap gap-3 px-4 py-2 text-xs text-orbit-accent">
        <button type="button" aria-expanded={review} onClick={() => setReview(!review)}>
          {review ? "Back to search" : "Review broken links"}
        </button>
        {!review && (
          <button type="button" onClick={() => updatePreferences({ savedSearch: { query, folder, tag: selectedTag } })}>
            {savedSearch ? "Replace saved search" : "Save search"}
          </button>
        )}
        {savedSearch && (
          <>
            <button type="button" onClick={() => {
              setQuery(savedSearch.query);
              setFolder(savedSearch.folder);
              setSelectedTag(savedSearch.tag);
              setReview(false);
              inputRef.current?.focus();
            }}>Run saved search</button>
            <button type="button" onClick={() => updatePreferences({ savedSearch: null })}>Forget search</button>
          </>
        )}
      </div>
      {review && searchOpen ? (
        <div className="max-h-[50dvh] space-y-3 overflow-auto px-4 pb-4 text-sm">
          <p className="text-xs text-orbit-secondary">Review the suggested Markdown, then open the source line to edit manually.</p>
          {(["unresolved", "missing-heading", "ambiguous"] as const).map(status => {
            const issues = index.notes.flatMap(n => n.outgoingLinks.filter(link => link.status === status));
            const label = { unresolved: "Unresolved targets", "missing-heading": "Missing headings", ambiguous: "Ambiguous links" }[status];
            return (
              <section key={status}>
                <h2>{label} ({issues.length})</h2>
                {issues.map((link, i) => {
                  const targets = link.candidateIds ?? (link.targetId ? [link.targetId] : []);
                  return (
                    <details key={i} className="my-1 rounded bg-orbit-elevated p-2 text-xs">
                      <summary className="cursor-pointer break-all">{link.sourceId} · L{link.line} · {link.raw}</summary>
                      <p className="my-2 break-words">{link.excerpt}</p>
                      {targets.length === 0 && <p>Check spelling or choose an existing note by typing [[ in the editor.</p>}
                      {targets.map(id => {
                        const path = id.includes("/") ? id : "/" + id;
                        const heading = status === "ambiguous" && link.heading ? "#" + link.heading : "";
                        return <code className="block break-all" key={id}>[[{path.slice(0, -3)}{heading}{link.label && "|" + link.label}]]</code>;
                      })}
                      <button type="button" className="mt-2 text-orbit-accent" onClick={() => {
                        setSearchOpen(false);
                        openNoteInDrawer(link.sourceId, "edit", undefined, link.line);
                      }}>Open source line</button>
                    </details>
                  );
                })}
              </section>
            );
          })}
        </div>
      ) : (
      <>
      {/* Quick Tag Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.06] px-4 py-2">
        <select aria-label="Filter folder" value={folder} onChange={e => setFolder(e.target.value)}
          className="max-w-32 rounded bg-orbit-panel text-xs text-orbit-secondary">
          <option value="">All folders</option>
          {folder && !Object.hasOwn(index.folderCounts, folder) && <option value={folder}>{folder} (missing)</option>}
          {Object.keys(index.folderCounts).map(f => <option key={f}>{f}</option>)}
        </select>
        <button
          type="button"
          onClick={() => setSelectedTag(null)}
          className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors ${
            selectedTag === null
              ? "bg-orbit-hover text-orbit-ivory ring-1 ring-white/[0.12]"
              : "text-orbit-muted hover:text-orbit-secondary"
          }`}
        >
          All tags
        </button>
        {selectedTag && !index.allTags.some(t => t.tag === selectedTag) && (
          <button type="button" className="shrink-0 text-xs text-orbit-accent" onClick={() => setSelectedTag(null)}>
            #{selectedTag} (missing) ×
          </button>
        )}
        {(searchOpen ? index.allTags : []).map(({ tag, count }) => (
            <button
              key={tag}
              type="button"
              onClick={() =>
                setSelectedTag((prev) => (prev === tag ? null : tag))
              }
              className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] transition-colors ${
                selectedTag === tag
                  ? "bg-orbit-accent/20 text-orbit-accent ring-1 ring-orbit-accent/40"
                  : "bg-orbit-elevated text-orbit-secondary hover:text-orbit-text"
              }`}
            >
              #{tag} ({count})
            </button>
          ))}
      </div>

      {/* Matching Notes List */}
      <ul
        role="list"
        className="max-h-[370px] overflow-y-auto divide-y divide-white/[0.04] p-2"
      >
        {results.map((note, idx) => {
          const name = note.hasDuplicateTitle ? note.path : note.title;
          const active = idx === activeIndex;
          const isFav = favorites.includes(note.id);
          return (
            <li key={note.id} aria-current={active}>
              <div
                onMouseMove={() => setActiveIndex(idx)}
                className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors ${
                  active ? "bg-orbit-hover" : "hover:bg-orbit-elevated/60"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    openNoteInDrawer(note.id, "read");
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: folderColor(note.folder) }}
                    />
                    <span className="truncate text-[14px] font-medium text-orbit-ivory">
                      {note.title}
                    </span>
                    {isFav && (
                      <Star
                        className="h-3 w-3 shrink-0 fill-orbit-journal text-orbit-journal"
                        strokeWidth={1.5}
                      />
                    )}
                    <span className="ml-auto max-w-[40%] truncate font-mono text-[11px] text-orbit-muted">
                      {note.folder}
                    </span>
                  </div>
                  {note.hasDuplicateTitle && (
                    <p className="break-all font-mono text-xs text-orbit-accent">{note.path}</p>
                  )}
                  <p className="mt-0.5 truncate text-[12.5px] text-orbit-secondary">
                    {note.excerpt}
                  </p>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      selectStar(note.id);
                      toggleFocusOnNote(note.id);
                    }}
                    title="Locate star on map"
                    aria-label={`Locate ${name} on 3D map`}
                    className="flex h-7 w-7 items-center justify-center rounded-md bg-orbit-elevated text-orbit-secondary ring-1 ring-white/[0.08] hover:text-orbit-ivory"
                  >
                    <Crosshair className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      openNoteInDrawer(note.id, "read");
                    }}
                    aria-label={`Read ${name}`}
                    className="flex h-7 items-center gap-1 rounded-md bg-orbit-elevated px-2 text-[11.5px] text-orbit-ivory ring-1 ring-white/[0.08] hover:bg-orbit-accent hover:text-orbit-void"
                  >
                    <BookOpen className="h-3 w-3" strokeWidth={1.5} />
                    Open
                  </button>
                </div>
              </div>
            </li>
          );
        })}

        {results.length === 0 && (
          <li className="py-10 text-center text-[13.5px] text-orbit-muted">
            No notes matched &ldquo;{query}&rdquo;
          </li>
        )}
      </ul>

      </>
      )}
      {/* Keyboard Hint Footer */}
      <div className="flex items-center justify-between border-t border-white/[0.06] bg-orbit-elevated/40 px-4 py-2 font-mono text-[11px] text-orbit-muted">
        <span>↑↓ Navigate · ↵ Open note · ⌘↵ Focus on 3D map</span>
        <span>Esc to close</span>
      </div>
    </dialog>
  );
}
