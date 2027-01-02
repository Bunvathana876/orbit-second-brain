"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Bot,
  Calendar,
  ChevronDown,
  ChevronRight,
  Code2,
  Folder,
  List,
  PanelLeftClose,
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
  { id: "agy", label: "AGY", role: "Plan", icon: Sparkles },
  { id: "codex", label: "Codex", role: "Code", icon: Code2 },
  { id: "claude-code", label: "Claude Code", role: "Review", icon: ShieldCheck },
];

export function Sidebar({ inert }: { inert: boolean }) {
  const {
    index,
    favorites,
    preferences,
    selectedNoteId,
    selectedFolder,
    controlsHidden,
    datasetScale,
    selectStar,
    selectFolder,
    openNoteInDrawer,
    openTodayNote,
    openAgentModal,
    updatePreferences,
    setSettingsOpen,
  } = useOrbit();

  const [expandedFolders, setExpandedFolders] = useState<
    Record<string, boolean>
  >({
    Projects: false,
    Development: false,
    "AI Lab": false,
    University: false,
    Resources: false,
    Journal: false,
  });
  const [starredOpen, setStarredOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(false);

  const isHidden =
    preferences.sidebarCollapsed || preferences.focusMode || controlsHidden;

  const notesByFolder = useMemo(() => {
    const grouped: Record<string, IndexedNote[]> = Object.create(null);
    if (isHidden) return grouped;
    for (const n of index.notes) (grouped[n.folder] ??= []).push(n);
    return grouped;
  }, [index.notes, isHidden]);

  const starredNotes = useMemo(
    () =>
      isHidden
        ? []
        : favorites
            .map((id) => index.notesById[id])
            .filter((n): n is IndexedNote => Boolean(n)),
    [favorites, index.notesById, isHidden]
  );

  if (isHidden) {
    return null;
  }

  const toggleFolderExpand = (folder: TopFolder) => {
    setExpandedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }));
  };

  return (
    <aside
      aria-label="Vault navigation"
      inert={inert}
      className="pointer-events-auto absolute left-3.5 top-[66px] bottom-16 z-[25] flex w-[224px] max-w-[calc(100vw-1.75rem)] flex-col rounded-2xl border border-orbit-border bg-orbit-panel/90 text-[13px] text-orbit-text backdrop-blur-md shadow-[0_16px_44px_rgba(0,0,0,0.62)] select-none"
    >
      {/* Compact Header */}
      <div className="flex items-center justify-between border-b border-orbit-border/75 px-3 py-2">
        <span className="font-mono text-[10.5px] uppercase tracking-wider text-orbit-muted">
          Explore vault
        </span>
        <button
          type="button"
          onClick={() => updatePreferences({ sidebarCollapsed: true })}
          aria-label="Hide navigator"
          className="flex h-6 w-6 items-center justify-center rounded-md text-orbit-muted transition-colors hover:bg-orbit-hover hover:text-orbit-text"
        >
          <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
      </div>

      {/* Quick Entry: Today & Starred */}
      <div className="border-b border-orbit-border/60 px-2 py-2 space-y-0.5">
        <button
          type="button"
          onClick={() => void openTodayNote()}
          className="flex h-8 w-full items-center justify-between rounded-xl px-2.5 text-[12.5px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-[0.98]"
        >
          <span className="flex items-center gap-2">
            <Calendar className="h-3.5 w-3.5 text-orbit-journal" strokeWidth={1.6} />
            <span>Today</span>
          </span>
          <kbd className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[9.5px] text-orbit-muted">
            ⇧⌘D
          </kbd>
        </button>

        <div>
          <button
            type="button"
            onClick={() => setStarredOpen((prev) => !prev)}
            aria-expanded={starredOpen}
            className="flex h-8 w-full items-center justify-between rounded-xl px-2.5 text-[12.5px] text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text"
          >
            <span className="flex items-center gap-2">
              <Star className="h-3.5 w-3.5 text-orbit-accent" strokeWidth={1.6} />
              <span>Starred</span>
            </span>
            <span className="flex items-center gap-1 font-mono text-[11px] tabular-nums text-orbit-muted">
              {starredNotes.length}
              {starredOpen ? (
                <ChevronDown className="h-3 w-3" strokeWidth={1.6} />
              ) : (
                <ChevronRight className="h-3 w-3" strokeWidth={1.6} />
              )}
            </span>
          </button>

          {starredOpen && starredNotes.length > 0 && (
            <ul role="list" className="mt-0.5 space-y-0.5 pl-2">
              {starredNotes.map((note) => {
                const active = note.id === selectedNoteId;
                return (
                  <li key={`fav-${note.id}`} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => selectStar(note.id)}
                      onDoubleClick={() => openNoteInDrawer(note.id, "read")}
                      className={`flex h-7 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 text-left text-[12px] transition-colors ${
                        active
                          ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/65"
                          : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: folderColor(note.folder) }}
                      />
                      <span className="truncate">{note.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openNoteInDrawer(note.id, "read")}
                      aria-label={`Open ${note.title}`}
                      title="Open in reader"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
                    >
                      <BookOpen className="h-3 w-3" strokeWidth={1.5} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Scrollable Constellations (Folders + File Tree) & Agents */}
      <div className="flex-1 overflow-y-auto px-2 py-2 space-y-3">
        <div>
          <div className="px-2 pb-1 font-mono text-[10px] uppercase tracking-wider text-orbit-muted">
            Constellations
          </div>
          <ul role="list" className="space-y-0.5">
            {Object.keys(index.folderCounts).map((folder) => {
              const items = notesByFolder[folder] ?? [];
              const expanded = Boolean(expandedFolders[folder]);
              const isHidden = preferences.hiddenFolders.includes(folder);
              const isFolderActive =
                selectedFolder === folder ||
                (selectedNoteId &&
                  index.notesById[selectedNoteId]?.folder === folder);

              return (
                <li key={folder}>
                  <div
                    className={`flex h-8 items-center rounded-xl px-1 transition-colors ${
                      selectedFolder === folder
                        ? "bg-orbit-hover ring-1 ring-orbit-nav/70 text-orbit-text"
                        : isFolderActive
                          ? "bg-orbit-elevated/80 text-orbit-text"
                          : "hover:bg-orbit-elevated/70"
                    } ${isHidden ? "opacity-45" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleFolderExpand(folder)}
                      aria-label={`${expanded ? "Collapse" : "Expand"} ${folder} notes`}
                      aria-expanded={expanded}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-orbit-muted hover:text-orbit-text"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.6} />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.6} />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => selectFolder(folder)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-1.5 pr-1.5 text-left text-[12.5px]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: folderColor(folder) }}
                        />
                        <span className="truncate font-medium">{folder}</span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                        {index.folderCounts[folder] ?? 0}
                      </span>
                    </button>
                  </div>

                  {expanded && items.length > 0 && (
                    <ul
                      role="list"
                      className="mt-0.5 mb-1.5 ml-3.5 border-l border-orbit-border/75 pl-1.5 space-y-0.5"
                    >
                      {items.slice(0, 40).map((note) => {
                        const active = note.id === selectedNoteId;
                        return (
                          <li
                            key={note.id}
                            className="group flex items-center gap-0.5"
                          >
                            <button
                              type="button"
                              onClick={() => selectStar(note.id)}
                              onDoubleClick={() =>
                                openNoteInDrawer(note.id, "read")
                              }
                              className={`flex h-7 min-w-0 flex-1 items-center justify-between gap-1 rounded-lg px-2 text-left text-[12px] transition-colors ${
                                active
                                  ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/65"
                                  : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
                              }`}
                            >
                              <span className="truncate">
                                {note.subfolder ? (
                                  <span className="mr-1 font-mono text-[9.5px] text-orbit-ailab">
                                    {note.subfolder}/
                                  </span>
                                ) : null}
                                {note.title}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openNoteInDrawer(note.id, "read")}
                              aria-label={`Open ${note.title}`}
                              title="Open note"
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-orbit-muted opacity-70 hover:bg-orbit-hover hover:text-orbit-text group-hover:opacity-100"
                            >
                              <BookOpen className="h-3 w-3" strokeWidth={1.5} />
                            </button>
                          </li>
                        );
                      })}
                      {items.length > 40 && (
                        <li className="px-2 py-1 font-mono text-[10.5px] text-orbit-muted">
                          +{items.length - 40} more (use Search)
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Recent Notes (when available in demo/vault) */}
        {datasetScale === "demo" && preferences.recentNotes.length > 0 && (
          <details className="px-2 text-[12px] text-orbit-muted">
            <summary className="cursor-pointer py-1 font-mono text-[10.5px] uppercase tracking-wider hover:text-orbit-secondary">
              Recent
            </summary>
            <div className="mt-1 space-y-0.5">
              {preferences.recentNotes.map(
                (id) =>
                  index.notesById[id] && (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openNoteInDrawer(id, "read")}
                      title={id}
                      className="block h-7 w-full truncate rounded-lg px-2 text-left text-[12px] text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
                    >
                      {index.notesById[id].title}
                    </button>
                  )
              )}
            </div>
          </details>
        )}

        {/* Collapsible Agents Launcher */}
        <div className="border-t border-orbit-border/60 pt-2">
          <button
            type="button"
            onClick={() => setAgentsOpen((prev) => !prev)}
            aria-expanded={agentsOpen}
            className="flex h-7 w-full items-center justify-between rounded-lg px-2 font-mono text-[10.5px] uppercase tracking-wider text-orbit-muted hover:text-orbit-secondary"
          >
            <span className="flex items-center gap-1.5">
              <Bot className="h-3.5 w-3.5" strokeWidth={1.6} />
              Agents
            </span>
            {agentsOpen ? (
              <ChevronDown className="h-3 w-3" strokeWidth={1.6} />
            ) : (
              <ChevronRight className="h-3 w-3" strokeWidth={1.6} />
            )}
          </button>

          {agentsOpen && (
            <ul role="list" className="mt-1 space-y-0.5">
              {AGENT_ITEMS.map((agent) => {
                const Icon = agent.icon;
                return (
                  <li key={agent.id}>
                    <button
                      type="button"
                      onClick={() => openAgentModal(agent.id)}
                      className="flex h-[30px] w-full items-center justify-between rounded-lg px-2 py-1 text-[12px] text-orbit-secondary transition-colors hover:bg-orbit-elevated hover:text-orbit-text"
                    >
                      <span className="flex items-center gap-2">
                        <Icon
                          className="h-3.5 w-3.5 text-orbit-ailab"
                          strokeWidth={1.6}
                        />
                        <span>{agent.label}</span>
                      </span>
                      <span className="text-[10.5px] text-orbit-muted">
                        {agent.role}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Compact Footer Controls */}
      <div className="flex items-center gap-1 border-t border-orbit-border/75 p-2">
        <button
          type="button"
          onClick={() =>
            updatePreferences({
              listViewFallback: !preferences.listViewFallback,
            })
          }
          aria-pressed={preferences.listViewFallback}
          className={`flex h-7 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[11.5px] transition-colors ${
            preferences.listViewFallback
              ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/60"
              : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
          }`}
        >
          <List className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span>{preferences.listViewFallback ? "3D map" : "List view"}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            updatePreferences({ lowPowerMode: !preferences.lowPowerMode })
          }
          aria-pressed={preferences.lowPowerMode}
          title={
            preferences.performanceProfile === "local-ai"
              ? "Local AI low-resource mode active (click for Balanced)"
              : "Low-power Eco mode"
          }
          className={`flex h-7 items-center justify-center gap-1 rounded-lg px-2 text-[11.5px] transition-colors ${
            preferences.lowPowerMode
              ? "bg-orbit-accent/20 font-medium text-orbit-accent ring-1 ring-orbit-accent/45"
              : "text-orbit-secondary hover:bg-orbit-elevated hover:text-orbit-text"
          }`}
        >
          <ZapOff className="h-3.5 w-3.5" strokeWidth={1.6} />
          <span>
            {preferences.performanceProfile === "local-ai" ? "Local AI" : "Eco"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Vault settings"
          title="Vault settings & recovery"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-orbit-secondary transition-colors hover:bg-orbit-elevated hover:text-orbit-text"
        >
          <Settings className="h-3.5 w-3.5" strokeWidth={1.6} />
        </button>
      </div>
    </aside>
  );
}
