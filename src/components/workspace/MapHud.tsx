"use client";

import React, { useMemo } from "react";
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Crosshair,
  Disc,
  Eye,
  FilePlus2,
  Folder,
  Globe,
  Minus,
  Network,
  Orbit,
  PanelLeft,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { FrameRate, useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { IndexedNote, MapMode } from "@/types/orbit";

const MODE_OPTIONS: {
  id: MapMode;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "black-hole", label: "Black hole", icon: Disc },
  { id: "galaxy", label: "Galaxy", icon: Sparkles },
  { id: "graph", label: "Graph", icon: Network },
];

function LinkSources({ note }: { note: IndexedNote }) {
  const { openNoteInDrawer } = useOrbit();
  const [expanded, setExpanded] = React.useState(false);
  return (
    <details className="mt-2 text-xs text-orbit-secondary" onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer">Markdown link sources</summary>
      <p className="my-2">Orbit guides and constellation lines are decorative. Select a link to see its full source line.</p>
      {expanded && (
        <div className="max-h-40 overflow-y-auto">
          {[...note.backlinks, ...note.outgoingLinks].map((link, i) => {
            if ("status" in link && link.status !== "resolved") return null;
            const target = "targetId" in link ? link.targetId : note.id;
            if (!target || target === link.sourceId) return null;
            return (
              <button
                key={i}
                type="button"
                className="block w-full break-words py-1 text-left hover:text-orbit-text"
                onClick={() => openNoteInDrawer(link.sourceId, "edit", undefined, link.line)}
              >
                <span className="block text-orbit-nav">{link.sourceId}:{link.line} → {target}</span>
                {link.excerpt}
              </button>
            );
          })}
        </div>
      )}
    </details>
  );
}

export function MapHud() {
  const {
    index,
    visibleNotes,
    favorites,
    preferences,
    storageLabel,
    datasetScale,
    selectedNote,
    selectedFolder,
    focusedAnchorId,
    focusedFolder,
    directNeighborIds,
    canGoBack,
    controlsHidden,
    drawerOpen,
    customizeOpen,
    setMapMode,
    updatePreferences,
    setCustomizeOpen,
    setSearchOpen,
    openNewNoteModal,
    setSettingsOpen,
    selectStar,
    selectFolder,
    focusNote,
    focusFolder,
    goBackView,
    returnToOverview,
    setControlsHidden,
    openNoteInDrawer,
    toggleFavorite,
    triggerRecenter,
    triggerZoom,
  } = useOrbit();

  const isFav = selectedNote ? favorites.includes(selectedNote.id) : false;
  const isFocusedOnSelected =
    Boolean(selectedNote) && focusedAnchorId === selectedNote?.id;

  const connectedDirectNotes = useMemo(() => {
    if (!selectedNote) return [];
    const ids = new Set<string>();
    for (const out of selectedNote.outgoingLinks) {
      if (out.status === "resolved" && out.targetId && out.targetId !== selectedNote.id) {
        ids.add(out.targetId);
      }
    }
    for (const inc of selectedNote.backlinks) {
      if (inc.sourceId !== selectedNote.id) {
        ids.add(inc.sourceId);
      }
    }
    return Array.from(ids)
      .map((id) => index.notesById[id])
      .filter((n): n is IndexedNote => Boolean(n))
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title));
  }, [index.notesById, selectedNote]);

  const folderInspectorNotes = useMemo(() => {
    if (!selectedFolder) return [];
    return index.notes
      .filter((n) => n.folder === selectedFolder)
      .sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title));
  }, [index.notes, selectedFolder]);

  // Minimal floating restore pill when controls are hidden via 'H'
  if (controlsHidden) {
    return (
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-end p-3.5">
        <button
          type="button"
          onClick={() => setControlsHidden(false)}
          className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-xl border border-orbit-border bg-orbit-panel/90 px-3 text-[12.5px] text-orbit-secondary backdrop-blur-md transition-colors hover:bg-orbit-hover hover:text-orbit-text"
        >
          <Eye className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.6} />
          <span>Show controls</span>
          <kbd className="ml-0.5 rounded bg-orbit-elevated px-1 font-mono text-[10px] text-orbit-muted">
            H
          </kbd>
        </button>
      </div>
    );
  }

  return (
    <>
      {/* 56px TOP NAVIGATION STRIP (Space extends beneath it to every edge) */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex h-14 items-center justify-between gap-2 bg-gradient-to-b from-orbit-void/85 via-orbit-void/45 to-transparent px-3.5">
        {/* Top Left: Navigator Toggle + Orbit Mark + Vault Status Indicator */}
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() =>
              updatePreferences({
                sidebarCollapsed: !preferences.sidebarCollapsed,
                focusMode: false,
              })
            }
            aria-label={
              preferences.sidebarCollapsed || preferences.focusMode
                ? "Open sidebar"
                : "Collapse sidebar"
            }
            title="Toggle navigator (⌘B)"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors active:scale-95 ${
              !preferences.sidebarCollapsed && !preferences.focusMode
                ? "border-orbit-nav/45 bg-orbit-panel/90 text-orbit-text"
                : "border-orbit-border bg-orbit-panel/85 text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-text"
            }`}
          >
            <PanelLeft className="h-4 w-4" strokeWidth={1.6} />
          </button>

          <div className="flex items-center gap-2 rounded-xl border border-orbit-border bg-orbit-panel/90 px-2.5 py-1.5 backdrop-blur-md">
            <Orbit
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-orbit-accent"
              strokeWidth={1.75}
            />
            <span className="text-[13.5px] font-semibold tracking-tight text-orbit-text">
              Orbit
            </span>
            <span
              aria-hidden="true"
              className="hidden min-[440px]:block h-3.5 w-px bg-orbit-border"
            />
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={
                datasetScale === "demo"
                  ? storageLabel
                  : `${datasetScale} benchmark`
              }
              className="hidden min-[440px]:inline-block truncate rounded-md px-1.5 py-0.5 font-mono text-[11px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text"
            >
              {datasetScale === "demo" ? storageLabel : `${datasetScale} benchmark`}
            </button>
          </div>
        </div>

        {/* Top Center: Black hole | Galaxy | Graph */}
        <div
          role="tablist"
          aria-label="Spatial visualization mode"
          onKeyDown={(e) => {
            const idx = MODE_OPTIONS.findIndex((o) => o.id === preferences.mapMode);
            let nextIdx: number | null = null;
            if (e.key === "ArrowRight") nextIdx = (idx + 1) % MODE_OPTIONS.length;
            else if (e.key === "ArrowLeft")
              nextIdx = (idx - 1 + MODE_OPTIONS.length) % MODE_OPTIONS.length;
            else if (e.key === "Home") nextIdx = 0;
            else if (e.key === "End") nextIdx = MODE_OPTIONS.length - 1;
            if (nextIdx !== null) {
              e.preventDefault();
              setMapMode(MODE_OPTIONS[nextIdx].id);
              const tabs = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
              tabs[nextIdx]?.focus();
            }
          }}
          className="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-orbit-border bg-orbit-panel/90 p-1 backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
        >
          {MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active =
              !preferences.listViewFallback && preferences.mapMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-label={opt.label}
                title={opt.label}
                aria-selected={active}
                onClick={() => setMapMode(opt.id)}
                className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 sm:px-3 text-[12.5px] sm:text-[13px] transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
                  active
                    ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                    : "text-orbit-secondary hover:text-orbit-text"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    active ? "text-orbit-nav" : "text-orbit-muted"
                  }`}
                  strokeWidth={1.6}
                />
                <span className="orbit-mode-text">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Top Right: Search, New note & View controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            title="Search (⌘K)"
            className="flex h-9 items-center gap-1.5 rounded-xl border border-orbit-border bg-orbit-panel/90 px-2.5 text-[12.5px] text-orbit-secondary backdrop-blur-md transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
          >
            <Search className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span className="orbit-hud-text">Search</span>
            <kbd className="orbit-hud-text rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10px] text-orbit-muted">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => openNewNoteModal(undefined, selectedFolder ?? "Projects")}
            aria-label="New note"
            title="New note (⌥⌘N)"
            className="flex h-9 items-center gap-1.5 rounded-xl border border-orbit-border bg-orbit-panel/90 px-2.5 text-[12.5px] text-orbit-secondary backdrop-blur-md transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
          >
            <FilePlus2
              className="h-3.5 w-3.5 text-orbit-accent"
              strokeWidth={1.6}
            />
            <span className="orbit-hud-text">New note</span>
          </button>

          <button
            type="button"
            onClick={() => setCustomizeOpen(!customizeOpen)}
            aria-label="View"
            aria-expanded={customizeOpen}
            title="View & camera presets"
            className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[12.5px] backdrop-blur-md transition-colors active:scale-95 ${
              customizeOpen
                ? "border-orbit-nav/60 bg-orbit-hover font-medium text-orbit-text"
                : "border-orbit-border bg-orbit-panel/90 text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-text"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.6} />
            <span className="orbit-hud-text">View</span>
          </button>
        </div>
      </header>

      {/* RIGHT FLOATING INSPECTOR (292px — Appears ONLY on Note or Folder Selection) */}
      {!drawerOpen &&
        !preferences.listViewFallback &&
        (selectedNote || selectedFolder) && (
          <section
            aria-label={
              selectedNote
                ? `Selected note inspector: ${selectedNote.title}`
                : `Selected folder inspector: ${selectedFolder}`
            }
            className="pointer-events-auto absolute inset-x-3.5 bottom-16 sm:inset-x-auto sm:right-3.5 sm:top-[68px] sm:bottom-auto z-20 sm:flex max-h-[40dvh] overflow-y-auto sm:max-h-[calc(100dvh-8.5rem)] sm:w-[296px] flex-col rounded-2xl border border-orbit-border bg-orbit-panel/95 p-3 sm:p-4 backdrop-blur-md shadow-[0_18px_44px_rgba(0,0,0,0.68)]"
          >
            {selectedNote ? (
              <>
                {/* Eyebrow & Star/Close actions */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => selectFolder(selectedNote.folder)}
                    className="flex items-center gap-1.5 truncate font-mono text-[10.5px] uppercase tracking-wider text-orbit-secondary hover:text-orbit-text"
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: folderColor(selectedNote.folder),
                      }}
                    />
                    <span className="truncate">{selectedNote.folder}</span>
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void toggleFavorite(selectedNote.id)}
                      aria-label={
                        isFav ? "Remove from Starred" : "Add to Starred"
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-accent active:scale-95"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          isFav ? "fill-orbit-accent text-orbit-accent" : ""
                        }`}
                        strokeWidth={1.6}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => selectStar(null)}
                      aria-label="Close inspector"
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.6} />
                    </button>
                  </div>
                </div>

                {/* Title & Path */}
                <h2 title={selectedNote.path} className="mt-1 line-clamp-2 break-words text-[19px] font-semibold tracking-tight text-orbit-text">
                  {selectedNote.title}
                </h2>
                <div className="truncate font-mono text-[11px] text-orbit-muted">
                  {selectedNote.path}
                </div>

                {/* Clean 2-line excerpt */}
                <p className="mt-2.5 line-clamp-1 sm:line-clamp-2 text-[13px] leading-relaxed text-orbit-secondary">
                  {selectedNote.excerpt}
                </p>

                {/* Two-column relationship stat boxes (Solar-System Simulator style) */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between sm:block rounded-xl border border-orbit-border/80 bg-orbit-elevated/70 px-3 py-1 sm:py-2">
                    <div className="text-[10.5px] text-orbit-muted">
                      Backlinks
                    </div>
                    <div className="mt-0.5 font-mono text-[15px] font-medium tabular-nums text-orbit-text">
                      {selectedNote.backlinks.length}
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:block rounded-xl border border-orbit-border/80 bg-orbit-elevated/70 px-3 py-1 sm:py-2">
                    <div className="text-[10.5px] text-orbit-muted">
                      Outgoing
                    </div>
                    <div className="mt-0.5 font-mono text-[15px] font-medium tabular-nums text-orbit-text">
                      {selectedNote.outgoingLinks.length}
                    </div>
                  </div>
                </div>

                {/* Open note & Focus buttons */}
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openNoteInDrawer(selectedNote.id, "read")}
                    className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orbit-accent px-3 py-1.5 text-[13px] font-medium text-orbit-void transition-[background-color,transform] duration-150 hover:bg-orbit-ivory active:scale-[0.97]"
                  >
                    <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Open note</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => focusNote(selectedNote.id)}
                    aria-pressed={isFocusedOnSelected}
                    className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-[13px] font-medium transition-[background-color,color,transform] duration-150 active:scale-[0.97] ${
                      isFocusedOnSelected
                        ? "border-orbit-accent/70 bg-orbit-hover text-orbit-ivory"
                        : "border-orbit-border bg-orbit-elevated text-orbit-text hover:bg-orbit-hover"
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <span>{isFocusedOnSelected ? "Focused" : "Focus"}</span>
                  </button>
                </div>

                {/* Connected Neighbors Chips + 1st/2nd Orbit Ring Toggle */}
                <div className="mt-3.5 sm:flex-1 sm:overflow-y-auto border-t border-orbit-border/75 pt-2.5">
                  <div className="flex items-center justify-between text-[11px] text-orbit-muted">
                    <span>
                      Connected notes ({connectedDirectNotes.length})
                    </span>
                    <div className="flex items-center gap-1">
                      {([1, 2] as const).map((depth) => (
                        <button
                          key={depth}
                          type="button"
                          onClick={() =>
                            updatePreferences({ neighborDepth: depth })
                          }
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10.5px] transition-colors ${
                            preferences.neighborDepth === depth
                              ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                              : "text-orbit-muted hover:text-orbit-secondary"
                          }`}
                        >
                          {depth === 1 ? "1st orbit" : "2nd orbit"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {connectedDirectNotes.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {connectedDirectNotes.slice(0, 12).map((neighbor) => {
                        const isDirect = directNeighborIds.has(neighbor.id);
                        return (
                          <button
                            key={neighbor.id}
                            type="button"
                            onClick={() => selectStar(neighbor.id)}
                            onDoubleClick={() => focusNote(neighbor.id)}
                            title={neighbor.path}
                            className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px] transition-colors ${
                              isDirect
                                ? "border-orbit-border bg-orbit-elevated/85 text-orbit-text hover:border-orbit-nav/60 hover:bg-orbit-hover"
                                : "border-orbit-border/60 bg-orbit-void/50 text-orbit-secondary"
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: folderColor(neighbor.folder),
                              }}
                            />
                            <span className="truncate">{neighbor.hasDuplicateTitle ? neighbor.path : neighbor.title}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-2 text-[12px] text-orbit-muted">
                      Isolated note · no real Markdown links yet
                    </p>
                  )}
                  {connectedDirectNotes.length > 0 && <LinkSources key={selectedNote.id} note={selectedNote} />}
                </div>
              </>
            ) : selectedFolder ? (
              <>
                {/* Folder Constellation Inspector */}
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-orbit-secondary">
                    <Folder className="h-3 w-3 text-orbit-nav" strokeWidth={1.6} />
                    Constellation
                  </span>
                  <button
                    type="button"
                    onClick={() => selectFolder(null)}
                    aria-label="Close inspector"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.6} />
                  </button>
                </div>

                <div className="mt-1 flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: folderColor(selectedFolder) }}
                  />
                  <h2 className="truncate text-[19px] font-semibold tracking-tight text-orbit-text">
                    {selectedFolder}
                  </h2>
                </div>
                <div className="mt-0.5 font-mono text-[11.5px] tabular-nums text-orbit-secondary">
                  {folderInspectorNotes.length}{" "}
                  {folderInspectorNotes.length === 1 ? "note" : "notes"} in
                  constellation
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => focusFolder(selectedFolder)}
                    aria-pressed={focusedFolder === selectedFolder}
                    className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orbit-accent px-3 text-[12.5px] font-medium text-orbit-void hover:bg-orbit-ivory active:scale-95"
                  >
                    <Crosshair className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Focus orbit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewNoteModal(undefined, selectedFolder)}
                    className="flex h-8 items-center justify-center gap-1 rounded-xl border border-orbit-border bg-orbit-elevated px-2.5 text-[12.5px] text-orbit-text hover:bg-orbit-hover active:scale-95"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <span>Add</span>
                  </button>
                </div>

                <ul
                  role="list"
                  className="mt-3 flex-1 space-y-1 overflow-y-auto border-t border-orbit-border/75 pt-2.5"
                >
                  {folderInspectorNotes.map((n) => (
                    <li
                      key={n.id}
                      className="flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 transition-colors hover:bg-orbit-elevated"
                    >
                      <button
                        type="button"
                        onClick={() => selectStar(n.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-[13px] font-medium text-orbit-text">
                          {n.title}
                        </div>
                        <div className="font-mono text-[10.5px] text-orbit-muted">
                          {n.degree} {n.degree === 1 ? "link" : "links"}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => openNoteInDrawer(n.id, "read")}
                        aria-label={`Open ${n.title}`}
                        className="shrink-0 rounded-md border border-orbit-border bg-orbit-panel px-2 py-1 text-[11px] text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-text"
                      >
                        Read
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        )}

      {/* BOTTOM BAR: Quiet Telemetry Left + Compact Centered Simulator Controls */}
      {!preferences.listViewFallback && (
        <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3.5 pb-3">
          {/* Bottom Left: Real Note & Link Telemetry */}
          <div className="pointer-events-auto hidden sm:flex justify-self-start items-center whitespace-nowrap gap-2 rounded-xl border border-orbit-border/80 bg-orbit-panel/80 px-3 py-1.5 font-mono text-[11.5px] tabular-nums text-orbit-secondary backdrop-blur-md">
            <Compass
              className="h-3.5 w-3.5 text-orbit-accent"
              strokeWidth={1.5}
            />
            <span>
              {visibleNotes.length}{" "}
              {visibleNotes.length === 1 ? "note" : "notes"}
            </span>
            <span className="text-orbit-muted">·</span>
            <span>
              {index.totalRealLinks}{" "}
              {index.totalRealLinks === 1 ? "link" : "links"}
            </span>
            {datasetScale !== "demo" && (
              <>
                <span className="text-orbit-muted">·</span>
                <span className="text-orbit-university">
                  <FrameRate />
                </span>
              </>
            )}
            {preferences.visualStyle === "ascii" && (
              <>
                <span className="text-orbit-muted">·</span>
                <span className="text-orbit-university">ASCII</span>
              </>
            )}
            {(preferences.performanceProfile === "local-ai" ||
              preferences.lowPowerMode) && (
              <>
                <span className="text-orbit-muted">·</span>
                <span className="text-orbit-accent">
                  {preferences.performanceProfile === "local-ai"
                    ? "Local AI"
                    : "Eco"}
                </span>
              </>
            )}
          </div>

          {/* Mobile sr-only link count parity for narrow layouts */}
          <span className="visually-hidden sm:hidden">
            {visibleNotes.length} {visibleNotes.length === 1 ? "note" : "notes"}{" "}
            · {index.totalRealLinks}{" "}
            {index.totalRealLinks === 1 ? "link" : "links"}
          </span>

          {/* Bottom Center: Compact Simulator Control Bar */}
          <div className="pointer-events-auto col-start-2 flex items-center gap-1 rounded-2xl border border-orbit-border bg-orbit-panel/90 px-2 py-1.5 backdrop-blur-md shadow-[0_12px_32px_rgba(0,0,0,0.55)]">
            {canGoBack && (
              <button
                type="button"
                onClick={goBackView}
                aria-label="Back to previous view"
                title="Return to previous focused view"
                className="flex h-8 items-center gap-1 rounded-xl border border-orbit-nav/45 bg-orbit-elevated px-2.5 text-[12.5px] font-medium text-orbit-text transition-colors hover:bg-orbit-hover active:scale-95"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-orbit-nav" strokeWidth={1.7} />
                <span>Back</span>
              </button>
            )}

            {/* Warm Accent Pause / Play Button (Solar-System Simulator signature) */}
            <button
              type="button"
              onClick={() =>
                updatePreferences({ paused: !preferences.paused })
              }
              aria-label={
                preferences.paused ? "Play space motion" : "Pause space motion"
              }
              title={preferences.paused ? "Resume motion" : "Pause motion"}
              className={`flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[12.5px] font-medium transition-transform active:scale-95 ${
                preferences.paused
                  ? "border border-orbit-accent/55 bg-orbit-elevated text-orbit-accent hover:bg-orbit-hover"
                  : "bg-orbit-accent text-orbit-void hover:bg-orbit-ivory"
              }`}
            >
              {preferences.paused ? (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" strokeWidth={1.6} />
                  <span className="orbit-hud-text">Play</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.8} />
                  <span className="orbit-hud-text">Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={returnToOverview}
              aria-label="Return to overview"
              title="Return to full mode overview"
              className="flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-[12.5px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <Globe className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span className="orbit-hud-text">Overview</span>
            </button>

            <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-orbit-border" />

            <button
              type="button"
              onClick={() => triggerZoom(1)}
              aria-label="Zoom in"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={() => triggerZoom(-1)}
              aria-label="Zoom out"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <Minus className="h-3.5 w-3.5" strokeWidth={1.6} />
            </button>

            <button
              type="button"
              onClick={triggerRecenter}
              aria-label="Reset camera"
              title="Reset view"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-[12.5px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.6} />
              <span className="orbit-hud-text">Reset</span>
            </button>
          </div>

          {/* Right subtle interaction hint */}
          <div className="orbit-map-hint hidden justify-self-end lg:flex items-center gap-2 font-mono text-[11px] text-orbit-muted">
            <span>Drag to orbit · Scroll to zoom · Shift-drag to pan</span>
          </div>
        </footer>
      )}
    </>
  );
}
