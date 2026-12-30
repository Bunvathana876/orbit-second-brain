"use client";

import React, { useMemo, useState } from "react";
import {
  Bot,
  Calendar,
  ChevronDown,
  ChevronRight,
  Code2,
  FilePlus2,
  Folder,
  List,
  Orbit,
  PanelLeftClose,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  ZapOff,
} from "lucide-react";
import { useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { AgentId, IndexedNote, TopFolder } from "@/types/orbit";

const AGENT_ITEMS: {
  id: AgentId;
  label: string;
  role: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}[] = [
  { id: "agy", label: "AGY", role: "Planning", icon: Sparkles },
  { id: "codex", label: "Codex", role: "Coding practice", icon: Code2 },
  { id: "claude-code", label: "Claude Code", role: "Review", icon: ShieldCheck },
];

export function Sidebar({ inert }: { inert: boolean }) {
  const {
    index,
    favorites,
    preferences,
    selectedNoteId,
    storageLabel,
    datasetScale,
    openNoteInDrawer,
    openNewNoteModal,
    setSearchOpen,
    openTodayNote,
    openAgentModal,
    updatePreferences,
    setSettingsOpen,
  } = useOrbit();

  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >({
    Projects: true,
    Development: false,
    "AI Lab": false,
    University: false,
    Resources: false,
    Journal: false,
  });
  const [starredOpen, setStarredOpen] = useState(true);

  const notesByFolder = useMemo(() => {
    const grouped: Record<string, IndexedNote[]> = Object.create(null);
    for (const n of index.notes) (grouped[n.folder] ??= []).push(n);
    return grouped;
  }, [index.notes]);

  const starredNotes = useMemo(
    () =>
      favorites
        .map((id) => index.notesById[id])
        .filter((n): n is IndexedNote => Boolean(n)),
    [favorites, index.notesById]
  );

  if (preferences.sidebarCollapsed || preferences.focusMode) {
    return null;
  }

  const toggleFolder = (folder: TopFolder) => {
    setExpandedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }));
  };

  return (
    <aside
      aria-label="Vault navigation"
      inert={inert}
      className="absolute inset-y-0 left-0 z-30 lg:relative flex h-full w-[244px] shrink-0 flex-col border-r border-white/[0.07] bg-orbit-panel text-[14px] text-orbit-text select-none"
    >
      {/* Top Brand Header */}
      <div className="flex h-12 items-center justify-between px-3.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded-md bg-orbit-elevated ring-1 ring-white/[0.08]"
          >
            <Orbit className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.7} />
          </span>
          <span className="font-medium tracking-tight text-orbit-text">
            Orbit
          </span>
          <span className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10px] text-orbit-secondary ring-1 ring-white/[0.07]">
            {datasetScale === "demo" ? storageLabel : `${datasetScale}`}
          </span>
        </div>

        <button
          type="button"
          onClick={() => updatePreferences({ sidebarCollapsed: true })}
          aria-label="Collapse sidebar"
          className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-orbit-accent"
        >
          <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Primary Quick Actions */}
      <nav aria-label="Quick actions" className="px-2.5 pt-3 pb-2 space-y-0.5">
        <button
          type="button"
          onClick={() => openNewNoteModal()}
          className="flex h-8 w-full items-center justify-between rounded-lg bg-orbit-elevated px-2.5 text-[13px] font-medium text-orbit-ivory ring-1 ring-white/[0.08] transition-[background-color,transform] duration-150 ease-out hover:bg-orbit-hover active:scale-[0.98]"
        >
          <span className="flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-orbit-accent" strokeWidth={1.5} />
            New note
          </span>
          <kbd className="rounded bg-orbit-void/60 px-1.5 py-0.5 font-mono text-[10px] text-orbit-muted">
            ⌥⌘N
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-[13px] text-orbit-secondary transition-[background-color,color,transform] duration-150 ease-out hover:bg-orbit-hover hover:text-orbit-text active:scale-[0.98]"
        >
          <span className="flex items-center gap-2">
            <Search className="h-4 w-4" strokeWidth={1.5} />
            Search
          </span>
          <kbd className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10px] text-orbit-muted">
            ⌘K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => void openTodayNote()}
          className="flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-[13px] text-orbit-secondary transition-[background-color,color,transform] duration-150 ease-out hover:bg-orbit-hover hover:text-orbit-text active:scale-[0.98]"
        >
          <span className="flex items-center gap-2">
            <Calendar className="h-4 w-4" strokeWidth={1.5} />
            Today
          </span>
          <kbd className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[10px] text-orbit-muted">
            ⇧⌘D
          </kbd>
        </button>
      </nav>

      {/* Scrollable Starred + Constellations + Agents */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-4">
        {/* Starred Notes */}
        <div>
          <button
            type="button"
            onClick={() => setStarredOpen((prev) => !prev)}
            aria-expanded={starredOpen}
            className="flex h-7 w-full items-center justify-between rounded-md px-1.5 text-[12px] font-medium text-orbit-muted hover:text-orbit-secondary"
          >
            <span className="flex items-center gap-1.5">
              {starredOpen ? (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              <Star className="h-3.5 w-3.5 text-orbit-journal" strokeWidth={1.5} />
              Starred
            </span>
            <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
              {starredNotes.length}
            </span>
          </button>

          {starredOpen && starredNotes.length > 0 && (
            <ul role="list" className="mt-1 space-y-0.5 pl-2">
              {starredNotes.map((note) => {
                const active = note.id === selectedNoteId;
                return (
                  <li key={`fav-${note.id}`}>
                    <button
                      type="button"
                      onClick={() => openNoteInDrawer(note.id, "read")}
                      className={`flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors ${
                        active
                          ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.08]"
                          : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(note.folder) }}
                      />
                      <span className="truncate">{note.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {datasetScale === "demo" && preferences.recentNotes.length > 0 && (
          <details className="px-1.5 text-[12px] text-orbit-muted">
            <summary className="cursor-pointer">Recent notes</summary>
            {preferences.recentNotes.map(id => index.notesById[id] && (
              <button key={id} onClick={() => openNoteInDrawer(id, "read")} title={id}
                className="block h-7 w-full truncate text-left text-orbit-secondary hover:text-orbit-text">
                {index.notesById[id].title}
              </button>
            ))}
          </details>
        )}

        {/* Folder Constellations */}
        <div>
          <div className="px-1.5 pb-1 text-[12px] font-medium text-orbit-muted">
            Constellations
          </div>
          <ul role="list" className="space-y-0.5">
            {Object.keys(index.folderCounts).map((folder) => {
              const items = notesByFolder[folder] ?? [];
              const expanded = Boolean(expandedFolders[folder]);
              const isHidden = preferences.hiddenFolders.includes(folder);

              return (
                <li key={folder}>
                  <button
                    type="button"
                    onClick={() => toggleFolder(folder)}
                    aria-expanded={expanded}
                    className={`flex h-8 w-full items-center justify-between rounded-md px-1.5 text-[13px] transition-colors hover:bg-orbit-elevated ${
                      isHidden ? "opacity-45" : "text-orbit-text"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {expanded ? (
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0 text-orbit-muted"
                          strokeWidth={1.5}
                        />
                      ) : (
                        <ChevronRight
                          className="h-3.5 w-3.5 shrink-0 text-orbit-muted"
                          strokeWidth={1.5}
                        />
                      )}
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(folder) }}
                      />
                      <span className="truncate">{folder}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                      {index.folderCounts[folder] ?? 0}
                    </span>
                  </button>

                  {expanded && items.length > 0 && (
                    <ul
                      role="list"
                      className="mt-0.5 mb-1.5 ml-3.5 border-l border-white/[0.06] pl-2 space-y-0.5"
                    >
                      {items.slice(0, 40).map((note) => {
                        const active = note.id === selectedNoteId;
                        return (
                          <li key={note.id}>
                            <button
                              type="button"
                              onClick={() => {
                                openNoteInDrawer(note.id, "read");
                              }}
                              className={`flex h-7 w-full items-center justify-between gap-1.5 rounded-md px-2 text-left text-[12.5px] transition-colors ${
                                active
                                  ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.08]"
                                  : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
                              }`}
                            >
                              <span className="truncate">
                                {note.subfolder ? (
                                  <span className="mr-1 font-mono text-[10px] text-orbit-ailab">
                                    {note.subfolder}/
                                  </span>
                                ) : null}
                                {note.title}
                              </span>
                              {note.isOrphan && (
                                <span
                                  title="Unlinked note"
                                  className="shrink-0 rounded bg-white/[0.05] px-1 font-mono text-[9px] text-orbit-muted"
                                >
                                  orphan
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                      {items.length > 40 && (
                        <li className="px-2 py-1 font-mono text-[11px] text-orbit-muted">
                          +{items.length - 40} more notes (use Search)
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* AI Agents Handoff Section */}
        <div>
          <div className="flex items-center justify-between px-1.5 pb-1 text-[12px] font-medium text-orbit-muted">
            <span className="flex items-center gap-1.5">
              <Bot className="h-3.5 w-3.5" strokeWidth={1.5} />
              Agents
            </span>
            <span className="font-mono text-[10px]">Manual review</span>
          </div>
          <ul role="list" className="space-y-0.5">
            {AGENT_ITEMS.map((agent) => {
              const Icon = agent.icon;
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    onClick={() => openAgentModal(agent.id)}
                    className="flex h-8 w-full items-center justify-between rounded-md px-2 text-[13px] text-orbit-secondary transition-[background-color,color,transform] duration-150 ease-out hover:bg-orbit-elevated hover:text-orbit-text active:scale-[0.98]"
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        className="h-3.5 w-3.5 text-orbit-ailab"
                        strokeWidth={1.5}
                      />
                      <span>{agent.label}</span>
                    </span>
                    <span className="text-[11px] text-orbit-muted">
                      {agent.role}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Bottom Vault Bar */}
      <div className="border-t border-white/[0.06] p-2.5 space-y-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              updatePreferences({
                listViewFallback: !preferences.listViewFallback,
              })
            }
            aria-pressed={preferences.listViewFallback}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-[12px] transition-colors ${
              preferences.listViewFallback
                ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.1]"
                : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
            }`}
          >
            <List className="h-3.5 w-3.5" strokeWidth={1.5} />
            {preferences.listViewFallback ? "3D map" : "List view"}
          </button>

          <button
            type="button"
            onClick={() =>
              updatePreferences({ lowPowerMode: !preferences.lowPowerMode })
            }
            aria-pressed={preferences.lowPowerMode}
            title="Reduce particles and DPR for battery efficiency"
            className={`flex h-8 items-center justify-center gap-1 rounded-md px-2 text-[12px] transition-colors ${
              preferences.lowPowerMode
                ? "bg-orbit-accent/15 font-medium text-orbit-accent ring-1 ring-orbit-accent/35"
                : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
            }`}
          >
            <ZapOff className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Eco</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex h-8 w-full items-center justify-between rounded-md px-2 text-[12.5px] text-orbit-secondary transition-colors hover:bg-orbit-elevated hover:text-orbit-text"
        >
          <span className="flex items-center gap-2 truncate">
            <Folder className="h-3.5 w-3.5 text-orbit-muted" strokeWidth={1.5} />
            <span className="truncate">{storageLabel}</span>
          </span>
          <Settings className="h-3.5 w-3.5 shrink-0 text-orbit-muted" strokeWidth={1.5} />
        </button>
      </div>
    </aside>
  );
}
