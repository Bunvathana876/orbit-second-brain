"use client";

import React from "react";
import {
  BookOpen,
  Compass,
  Crosshair,
  Disc,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { FrameRate, useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { MapMode } from "@/types/orbit";

const MODE_OPTIONS: {
  id: MapMode;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "black-hole", label: "Black hole", icon: Disc },
  { id: "galaxy", label: "Galaxy", icon: Sparkles },
  { id: "graph", label: "Graph", icon: Network },
];

export function MapHud() {
  const {
    index,
    visibleNotes,
    favorites,
    preferences,
    datasetScale,
    selectedNote,
    focusedAnchorId,
    drawerOpen,
    customizeOpen,
    setMapMode,
    updatePreferences,
    setCustomizeOpen,
    selectStar,
    openNoteInDrawer,
    toggleFocusOnNote,
    toggleFavorite,
    triggerRecenter,
    triggerZoom,
  } = useOrbit();

  const isFav = selectedNote ? favorites.includes(selectedNote.id) : false;
  const isFocusedOnSelected =
    Boolean(selectedNote) && focusedAnchorId === selectedNote?.id;

  return (
    <>
      {/* TOP BAR HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex h-13 items-center justify-between px-3.5 pt-2.5">
        {/* Left: Sidebar uncollapse or Focus Mode badge */}
        <div className="pointer-events-auto flex items-center gap-2">
          {(preferences.sidebarCollapsed || preferences.focusMode) && (
            <button
              type="button"
              onClick={() =>
                updatePreferences({
                  sidebarCollapsed: false,
                  focusMode: false,
                })
              }
              aria-label="Open sidebar"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-orbit-panel/90 px-2.5 text-[13px] text-orbit-secondary ring-1 ring-white/[0.08] backdrop-blur-md transition-[background-color,color,transform] duration-150 hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
              <span className="orbit-hud-text">Sidebar</span>
            </button>
          )}
        </div>

        {/* Center: Compact Black hole / Galaxy / Graph Segmented Selector */}
        <div
          role="tablist"
          aria-label="Spatial visualization mode"
          className="pointer-events-auto flex items-center gap-0.5 rounded-xl bg-orbit-panel/90 p-1 ring-1 ring-white/[0.09] backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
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
                className={`flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 sm:px-3 text-[12.5px] sm:text-[13px] transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
                  active
                    ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.1]"
                    : "text-orbit-secondary hover:text-orbit-text"
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    active ? "text-orbit-accent" : "text-orbit-muted"
                  }`}
                  strokeWidth={1.5}
                />
                <span className="orbit-mode-text">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Customize & Focus mode */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCustomizeOpen(!customizeOpen)}
            aria-label="Customize"
            aria-expanded={customizeOpen}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] ring-1 backdrop-blur-md transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
              customizeOpen
                ? "bg-orbit-hover font-medium text-orbit-ivory ring-orbit-accent/40"
                : "bg-orbit-panel/90 text-orbit-secondary ring-white/[0.08] hover:bg-orbit-hover hover:text-orbit-text"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span className="orbit-hud-text">Customize</span>
          </button>

          <button
            type="button"
            onClick={() =>
              updatePreferences({ focusMode: !preferences.focusMode })
            }
            aria-label="Focus mode"
            aria-pressed={preferences.focusMode}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] ring-1 backdrop-blur-md transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
              preferences.focusMode
                ? "bg-orbit-accent text-orbit-void font-medium ring-orbit-accent"
                : "bg-orbit-panel/90 text-orbit-secondary ring-white/[0.08] hover:bg-orbit-hover hover:text-orbit-text"
            }`}
          >
            {preferences.focusMode ? (
              <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.6} />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
            )}
            <span className="orbit-hud-text">Focus mode</span>
          </button>
        </div>
      </header>

      {/* FLOATING STAR PREVIEW CARD (matches 00:28-00:30.5 in reference/second-brain.mp4) */}
      {selectedNote && !drawerOpen && !preferences.listViewFallback && (
        <section
          aria-label={`Selected note preview: ${selectedNote.title}`}
          className="pointer-events-auto absolute bottom-14 left-4 z-20 w-[332px] max-w-[calc(100vw-2rem)] rounded-xl bg-orbit-panel/95 p-3.5 ring-1 ring-white/[0.1] backdrop-blur-md shadow-[0_16px_40px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-medium text-orbit-ivory">
                {selectedNote.title}
              </h2>
              <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-orbit-secondary">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: folderColor(selectedNote.folder),
                  }}
                />
                <span className="truncate">{selectedNote.path}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void toggleFavorite(selectedNote.id)}
                aria-label={isFav ? "Remove from Starred" : "Add to Starred"}
                className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-journal active:scale-95"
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
                onClick={() => selectStar(null)}
                aria-label="Close note preview"
                className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          {/* Tags */}
          {selectedNote.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {selectedNote.tags.slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10.5px] text-orbit-secondary ring-1 ring-white/[0.06]"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}

          {/* Backlinks & Outgoing metrics */}
          <div className="mt-2 flex items-center gap-2 font-mono text-[11px] tabular-nums text-orbit-muted">
            <span>← {selectedNote.backlinks.length} backlinks</span>
            <span>·</span>
            <span>→ {selectedNote.outgoingLinks.length} outgoing</span>
            <span>·</span>
            <span>{selectedNote.updatedAt.slice(0, 10)}</span>
          </div>

          {/* Clean 2-line excerpt */}
          <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-orbit-secondary">
            {selectedNote.excerpt}
          </p>

          {/* Primary & Focus Actions */}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => openNoteInDrawer(selectedNote.id, "read")}
              className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-orbit-accent px-3 text-[13px] font-medium text-orbit-void transition-[background-color,transform] duration-150 ease-out hover:bg-orbit-ivory active:scale-[0.97]"
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
              Open note
            </button>
            <button
              type="button"
              onClick={() => toggleFocusOnNote(selectedNote.id)}
              aria-pressed={isFocusedOnSelected}
              className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium ring-1 transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] ${
                isFocusedOnSelected
                  ? "bg-orbit-hover text-orbit-ivory ring-orbit-accent/50"
                  : "bg-orbit-elevated text-orbit-text ring-white/[0.08] hover:bg-orbit-hover"
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" strokeWidth={1.5} />
              {isFocusedOnSelected ? "Focused" : "Focus"}
            </button>
          </div>

          {/* 1st / 2nd degree neighbor toggle (directly inspired by 00:28.5) */}
          <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px] text-orbit-muted">
            <span>Related neighborhood</span>
            <div className="flex items-center gap-1">
              {([1, 2] as const).map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => updatePreferences({ neighborDepth: depth })}
                  className={`rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors ${
                    preferences.neighborDepth === depth
                      ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.1]"
                      : "text-orbit-muted hover:text-orbit-secondary"
                  }`}
                >
                  {depth === 1 ? "1st" : "2nd"}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* BOTTOM HUD BAR */}
      {!preferences.listViewFallback && (
        <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 px-3.5 pb-3">
          {/* Left: Real live note & link counts */}
          <div className="pointer-events-auto flex items-center whitespace-nowrap gap-2 rounded-lg bg-orbit-panel/85 px-2.5 py-1.5 font-mono text-[11.5px] tabular-nums text-orbit-secondary ring-1 ring-white/[0.07] backdrop-blur-md">
            <Compass className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.5} />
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
                <span className="text-orbit-university"><FrameRate /></span>
              </>
            )}
            {preferences.lowPowerMode && (
              <>
                <span className="text-orbit-muted">·</span>
                <span className="text-orbit-accent">Low power</span>
              </>
            )}
          </div>

          {/* Center: First-use brief interaction hint */}
          {!preferences.dismissedHint && (
            <div className="pointer-events-auto orbit-map-hint flex items-center gap-2.5 rounded-lg bg-orbit-panel/85 px-3 py-1.5 text-[12px] text-orbit-secondary ring-1 ring-white/[0.07] backdrop-blur-md">
              <span>
                Drag to orbit · Scroll to zoom · Click any star to inspect
              </span>
              <button
                type="button"
                onClick={() => updatePreferences({ dismissedHint: true })}
                className="rounded bg-orbit-elevated px-1.5 py-0.5 text-[11px] text-orbit-text hover:bg-orbit-hover"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Right: Pause, Zoom +/-, Recenter */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-lg bg-orbit-panel/85 p-1 ring-1 ring-white/[0.07] backdrop-blur-md">
            {/* WCAG 2.2.2 Pause/Play control: label swaps between Play/Pause without redundant aria-pressed */}
            <button
              type="button"
              onClick={() =>
                updatePreferences({ paused: !preferences.paused })
              }
              aria-label={
                preferences.paused ? "Play space motion" : "Pause space motion"
              }
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              {preferences.paused ? (
                <>
                  <Play className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.5} />
                  <span className="orbit-hud-text">Play</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span className="orbit-hud-text">Pause</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => triggerZoom(1)}
              aria-label="Zoom in"
              className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => triggerZoom(-1)}
              aria-label="Zoom out"
              className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <Minus className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => {
                toggleFocusOnNote(null);
                triggerRecenter();
              }}
              aria-label="Recenter camera"
              className="flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="orbit-hud-text">Recenter</span>
            </button>
          </div>
        </footer>
      )}
    </>
  );
}
