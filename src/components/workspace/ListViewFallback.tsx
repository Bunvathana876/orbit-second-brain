"use client";

import React, { useMemo, useState } from "react";
import { BookOpen, Orbit, Search, Star } from "lucide-react";
import { useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { searchNotes } from "@/lib/markdown/search";

export function ListViewFallback() {
  const {
    index,
    visibleNotes,
    webgl,
    favorites,
    selectedNoteId,
    openNoteInDrawer,
    toggleFavorite,
    updatePreferences,
  } = useOrbit();

  const [query, setQuery] = useState("");
  const [activeFolder, setActiveFolder] = useState("");

  const [limit, setLimit] = useState(100);
  const filtered = useMemo(() => {
    return searchNotes(visibleNotes, query, activeFolder);
  }, [activeFolder, query, visibleNotes]);

  return (
    <div className="flex h-full w-full flex-col bg-orbit-void pt-16 px-4 sm:px-8 pb-6 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-orbit-border">
          <div>
            <h1 className="text-[18px] font-medium text-orbit-ivory">
              Accessible note index
            </h1>
            <p className="text-[13px] text-orbit-secondary">
              Keyboard-navigable 2D view · Works offline and without WebGL
            </p>
          </div>

          <button
            type="button"
            disabled={!webgl}
            onClick={() => updatePreferences({ listViewFallback: false })}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-orbit-elevated px-3 text-[13px] text-orbit-ivory ring-1 ring-white/[0.1] hover:bg-orbit-hover"
          >
            <Orbit className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.5} />
            {webgl ? "Return to 3D universe" : "WebGL 2 unavailable"}
          </button>
        </div>

        {/* Search & Folder Filter Pills */}
        <div className="mt-4 flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <label htmlFor="list-fallback-search" className="visually-hidden">
              Filter notes by title, body, folder, or tag
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-orbit-muted"
              strokeWidth={1.5}
            />
            <input
              id="list-fallback-search"
              type="search"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setLimit(100); }}
              placeholder="Filter notes in English or Khmer..."
              className="h-9 w-full rounded-lg bg-orbit-panel pl-9 pr-3 text-[13.5px] text-orbit-text ring-1 ring-white/[0.09] placeholder:text-orbit-muted focus:outline-none focus:ring-2 focus:ring-orbit-accent"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(["", ...Object.keys(index.folderCounts)] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => { setActiveFolder(f); setLimit(100); }}
                className={`h-8 rounded-lg px-2.5 text-[12.5px] transition-colors ${
                  activeFolder === f
                    ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.12]"
                    : "bg-orbit-panel text-orbit-secondary hover:text-orbit-text"
                }`}
              >
                {f || "All"}
              </button>
            ))}
          </div>
        </div>

        {/* Semantic Accessible Table */}
        <div className="mt-4 overflow-x-auto rounded-xl border border-orbit-border bg-orbit-panel">
          <table className="w-full border-collapse text-left text-[13.5px]">
            <caption className="visually-hidden">
              Filtered Markdown notes in Orbit
            </caption>
            <thead>
              <tr className="border-b border-white/[0.07] bg-orbit-elevated/60 text-[12px] text-orbit-muted">
                <th scope="col" className="py-2.5 pl-4 pr-3 font-medium">
                  Note
                </th>
                <th scope="col" className="hidden sm:table-cell py-2.5 px-3 font-medium">
                  Constellation
                </th>
                <th
                  scope="col"
                  className="hidden md:table-cell py-2.5 px-3 font-medium"
                >
                  Tags
                </th>
                <th
                  scope="col"
                  className="hidden sm:table-cell py-2.5 px-3 text-right font-medium font-mono"
                >
                  Links
                </th>
                <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-medium">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filtered.slice(0, limit).map((note) => {
                const isFav = favorites.includes(note.id);
                const isSelected = note.id === selectedNoteId;
                return (
                  <tr
                    key={note.id}
                    className={`transition-colors hover:bg-orbit-elevated/70 ${
                      isSelected ? "bg-orbit-hover/60" : ""
                    }`}
                  >
                    <th scope="row" className="py-2.5 pl-4 pr-3 font-normal">
                      <button
                        type="button"
                        onClick={() => openNoteInDrawer(note.id, "read")}
                        className="max-w-[calc(100vw-13rem)] sm:max-w-xs lg:max-w-sm text-left group"
                      >
                        <span className="block truncate font-medium text-orbit-ivory group-hover:text-orbit-accent">
                          {note.hasDuplicateTitle ? note.path : note.title}
                        </span>
                        <span className="block truncate text-[12px] text-orbit-muted">
                          <span className="sm:hidden">{note.folder} · {note.degree} links · </span>{note.excerpt}
                        </span>
                      </button>
                    </th>
                    <td className="hidden sm:table-cell py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-orbit-secondary">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: folderColor(note.folder) }}
                        />
                        {note.folder}
                      </span>
                    </td>
                    <td className="hidden md:table-cell py-2.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {note.tags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10.5px] text-orbit-secondary"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="hidden sm:table-cell py-2.5 px-3 text-right font-mono text-[12px] tabular-nums text-orbit-secondary">
                      {note.degree}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(note.id)}
                          aria-label={
                            isFav
                              ? `Unstar ${note.title}`
                              : `Star ${note.title}`
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-journal"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              isFav
                                ? "fill-orbit-journal text-orbit-journal"
                                : ""
                            }`}
                            strokeWidth={1.5}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openNoteInDrawer(note.id, "read")}
                          aria-label={`Open ${note.hasDuplicateTitle ? note.path : note.title}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-orbit-elevated px-2.5 text-[12px] text-orbit-ivory ring-1 ring-white/[0.08] hover:bg-orbit-hover"
                        >
                          <BookOpen className="h-3 w-3" strokeWidth={1.5} />
                          Open
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="py-8 text-center text-[13px] text-orbit-muted"
                  >
                    No matching notes found for &ldquo;{query}&rdquo;
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {limit < filtered.length && (
            <button className="w-full p-3 text-sm text-orbit-accent hover:bg-orbit-hover" type="button" onClick={() => setLimit(limit + 100)}>
              Show more notes ({limit} of {filtered.length})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
