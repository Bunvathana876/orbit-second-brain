"use client";

import React, { useEffect, useRef } from "react";
import { Camera, Cpu, EyeOff, RotateCcw, X } from "lucide-react";
import { FrameRate, useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { DEFAULT_PREFERENCES } from "@/lib/vault/repository";
import {
  AsciiDensity,
  DatasetScale,
  GalaxyPreset,
  PerformanceProfile,
  SceneCameraPreset,
  TopFolder,
  VisualStyle,
} from "@/types/orbit";

const VISUAL_STYLES: { id: VisualStyle; label: string; hint: string }[] = [
  {
    id: "cinematic",
    label: "Cinematic 3D",
    hint: "WebGL shaders · volumetric galaxy & relativistic disc",
  },
  {
    id: "ascii",
    label: "ASCII",
    hint: "Lightweight Canvas 2D glyphs · Event Horizon & Spiral Bloom",
  },
];

const ASCII_DENSITIES: { id: AsciiDensity; label: string }[] = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

const PERFORMANCE_PROFILES: {
  id: PerformanceProfile;
  label: string;
  hint: string;
}[] = [
  {
    id: "local-ai",
    label: "Local AI",
    hint: "Local AI — Minimize background graphics and processing to leave more resources available for local AI models.",
  },
  {
    id: "eco",
    label: "Eco",
    hint: "Coolest Mac & battery · 10–30 FPS · 0 FPS static",
  },
  {
    id: "balanced",
    label: "Balanced",
    hint: "Default · 12–60 FPS · adaptive idle · 0 FPS static",
  },
  {
    id: "performance",
    label: "Perf",
    hint: "Maximum detail · up to 60 FPS · 0 FPS static",
  },
  {
    id: "auto",
    label: "Auto",
    hint: "Adapts automatically with frame-time hysteresis",
  },
];

const CAMERA_PRESETS: { id: SceneCameraPreset; label: string }[] = [
  { id: "tilted", label: "Tilted" },
  { id: "edge-on", label: "Edge-on" },
  { id: "overhead", label: "Overhead" },
  { id: "close", label: "Close" },
];

const GALAXY_PRESETS: { id: GalaxyPreset; title: string; subtitle: string }[] =
  [
    {
      id: "galaxy",
      title: "Milky Way",
      subtitle: "Barred spiral · dust lanes",
    },
    {
      id: "spiral",
      title: "Grand spiral",
      subtitle: "Tightly wound arms",
    },
    {
      id: "orbits",
      title: "Orbits",
      subtitle: "Hubs at core · outer shells",
    },
    {
      id: "deep-field",
      title: "Deep field",
      subtitle: "Wide expanse · deep black",
    },
    {
      id: "minimal",
      title: "Minimal",
      subtitle: "Low dust · crisp stars",
    },
  ];

export function CustomizePanel() {
  const {
    index,
    preferences,
    customizeOpen,
    datasetScale,
    setCustomizeOpen,
    updatePreferences,
    applyCameraPreset,
    setControlsHidden,
    setDatasetScale,
  } = useOrbit();

  const panelRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const styleRadioRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (customizeOpen) {
      openerRef.current = document.activeElement as HTMLElement | null;
      const frame = requestAnimationFrame(() => {
        if (!panelRef.current?.contains(document.activeElement)) {
          panelRef.current
            ?.querySelector<HTMLButtonElement>('button[aria-label="Close view settings"]')
            ?.focus();
        }
      });
      return () => cancelAnimationFrame(frame);
    } else if (openerRef.current) {
      const target = openerRef.current;
      openerRef.current = null;
      if (target.isConnected) {
        target.focus();
      } else {
        document.querySelector<HTMLButtonElement>('button[aria-label="View"]')?.focus();
      }
    }
  }, [customizeOpen]);

  if (!customizeOpen) return null;

  const toggleFolderVisibility = (folder: TopFolder) => {
    const exists = preferences.hiddenFolders.includes(folder);
    const next = exists
      ? preferences.hiddenFolders.filter((f) => f !== folder)
      : [...preferences.hiddenFolders, folder];
    updatePreferences({ hiddenFolders: next });
  };

  return (
    <aside
      ref={panelRef}
      aria-label="View and appearance settings"
      className="pointer-events-auto absolute right-3.5 top-[62px] z-30 flex max-h-[calc(100dvh-5.5rem)] w-[312px] max-w-[calc(100vw-1.75rem)] flex-col rounded-2xl border border-orbit-border bg-orbit-panel/95 backdrop-blur-md shadow-[0_20px_52px_rgba(0,0,0,0.72)]"
    >
      <div className="flex items-center justify-between border-b border-orbit-border px-3.5 py-2.5">
        <h2 className="text-[13.5px] font-medium text-orbit-text">
          View & graphics
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              updatePreferences({
                visualStyle: DEFAULT_PREFERENCES.visualStyle,
                asciiDensity: DEFAULT_PREFERENCES.asciiDensity,
                galaxyPreset: DEFAULT_PREFERENCES.galaxyPreset,
                glowIntensity: DEFAULT_PREFERENCES.glowIntensity,
                dustDensity: DEFAULT_PREFERENCES.dustDensity,
                labelDensity: DEFAULT_PREFERENCES.labelDensity,
                autoOrbit: DEFAULT_PREFERENCES.autoOrbit,
                lowPowerMode: DEFAULT_PREFERENCES.lowPowerMode,
                performanceProfile: DEFAULT_PREFERENCES.performanceProfile,
                showPerfMonitor: DEFAULT_PREFERENCES.showPerfMonitor,
                showOrbitalGuides: DEFAULT_PREFERENCES.showOrbitalGuides,
                showOrphans: DEFAULT_PREFERENCES.showOrphans,
                showUnresolved: DEFAULT_PREFERENCES.showUnresolved,
                hiddenFolders: [],
              })
            }
            className="flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.6} />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setCustomizeOpen(false)}
            aria-label="Close view settings"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      <div className="overflow-y-auto p-3.5 space-y-4 text-[12.5px]">
        {/* Visual Style Switcher (Cinematic 3D / ASCII) */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-orbit-secondary">
              Visual style
            </span>
            <span className="font-mono text-[10.5px] text-orbit-muted">
              {preferences.visualStyle === "ascii" ? "ASCII" : "Cinematic 3D"}
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="Visual style"
            className="grid grid-cols-2 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1"
          >
            {VISUAL_STYLES.map((style, idx) => {
              const active = preferences.visualStyle === style.id;
              return (
                <button
                  key={style.id}
                  ref={(el) => {
                    styleRadioRefs.current[idx] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() =>
                    updatePreferences({
                      visualStyle: style.id,
                      ...(style.id === "ascii" ? { listViewFallback: false } : {}),
                    })
                  }
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (
                      e.key === "ArrowRight" ||
                      e.key === "ArrowDown" ||
                      e.key === "ArrowLeft" ||
                      e.key === "ArrowUp"
                    ) {
                      nextIdx = (idx + 1) % VISUAL_STYLES.length;
                    } else if (e.key === "Home") {
                      nextIdx = 0;
                    } else if (e.key === "End") {
                      nextIdx = VISUAL_STYLES.length - 1;
                    }
                    if (nextIdx !== null) {
                      e.preventDefault();
                      const chosen = VISUAL_STYLES[nextIdx].id;
                      updatePreferences({
                        visualStyle: chosen,
                        ...(chosen === "ascii" ? { listViewFallback: false } : {}),
                      });
                      styleRadioRefs.current[nextIdx]?.focus();
                    }
                  }}
                  className={`h-7 rounded-lg py-0.5 text-[11.5px] transition-colors ${
                    active
                      ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                      : "text-orbit-muted hover:text-orbit-text"
                  }`}
                >
                  {style.label}
                </button>
              );
            })}
          </div>
          <span className="mt-1 block text-[10.5px] text-orbit-muted">
            {
              VISUAL_STYLES.find((s) => s.id === preferences.visualStyle)?.hint
            }
          </span>

          {preferences.visualStyle === "ascii" && (
            <div className="mt-2.5">
              <span className="mb-1.5 block text-[12px] text-orbit-secondary">
                Character density
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1">
                {ASCII_DENSITIES.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={preferences.asciiDensity === d.id}
                    onClick={() => updatePreferences({ asciiDensity: d.id })}
                    className={`h-7 rounded-lg py-0.5 text-[11.5px] transition-colors ${
                      preferences.asciiDensity === d.id
                        ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                        : "text-orbit-muted hover:text-orbit-text"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Camera Angle Presets (Tilted, Edge-on, Overhead, Close) */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-orbit-secondary">
              <Camera className="h-3.5 w-3.5 text-orbit-nav" strokeWidth={1.6} />
              Camera angle
            </span>
            <button
              type="button"
              onClick={() => {
                setCustomizeOpen(false);
                setControlsHidden(true);
              }}
              className="flex items-center gap-1 text-[11px] text-orbit-muted hover:text-orbit-text"
            >
              <EyeOff className="h-3 w-3" strokeWidth={1.5} />
              Hide UI (H)
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1">
            {CAMERA_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyCameraPreset(preset.id)}
                className="h-7 rounded-lg text-[11.5px] font-medium text-orbit-secondary transition-colors hover:bg-orbit-hover hover:text-orbit-text active:scale-95"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Orbital Guides, Motion & Labels */}
        <div className="space-y-2.5 border-t border-orbit-border/75 pt-3">
          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-orbit-secondary">Orbital guides</span>
            <input
              type="checkbox"
              checked={preferences.showOrbitalGuides}
              onChange={(e) =>
                updatePreferences({ showOrbitalGuides: e.target.checked })
              }
              className="h-4 w-4 rounded accent-orbit-accent"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-orbit-secondary">Ambient auto-orbit</span>
            <input
              type="checkbox"
              checked={preferences.autoOrbit}
              onChange={(e) =>
                updatePreferences({ autoOrbit: e.target.checked })
              }
              className="h-4 w-4 rounded accent-orbit-accent"
            />
          </label>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[12px] text-orbit-secondary">
                Performance profile
              </span>
              <span className="font-mono text-[10.5px] text-orbit-muted">
                {PERFORMANCE_PROFILES.find(
                  (p) => p.id === preferences.performanceProfile
                )?.label ?? preferences.performanceProfile}
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Performance profile"
              className="grid grid-cols-3 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1"
            >
              {PERFORMANCE_PROFILES.map((prof, idx) => {
                const active = preferences.performanceProfile === prof.id;
                return (
                  <button
                    key={prof.id}
                    ref={(el) => {
                      radioRefs.current[idx] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() =>
                      updatePreferences({ performanceProfile: prof.id })
                    }
                    onKeyDown={(e) => {
                      const len = PERFORMANCE_PROFILES.length;
                      let nextIdx: number | null = null;
                      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                        nextIdx = (idx + 1) % len;
                      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                        nextIdx = (idx - 1 + len) % len;
                      } else if (e.key === "Home") {
                        nextIdx = 0;
                      } else if (e.key === "End") {
                        nextIdx = len - 1;
                      }
                      if (nextIdx !== null) {
                        e.preventDefault();
                        updatePreferences({
                          performanceProfile: PERFORMANCE_PROFILES[nextIdx].id,
                        });
                        radioRefs.current[nextIdx]?.focus();
                      }
                    }}
                    className={`h-7 rounded-lg py-0.5 text-[11px] transition-colors ${
                      active
                        ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                        : "text-orbit-muted hover:text-orbit-text"
                    }`}
                  >
                    {prof.label}
                  </button>
                );
              })}
            </div>
            <span className="mt-1 block text-[10.5px] text-orbit-muted">
              {
                PERFORMANCE_PROFILES.find(
                  (p) => p.id === preferences.performanceProfile
                )?.hint
              }
            </span>
          </div>

          <div>
            <span className="mb-1.5 block text-[12px] text-orbit-secondary">
              Labels
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1">
              {(["minimal", "smart", "all"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => updatePreferences({ labelDensity: lvl })}
                  className={`h-7 rounded-lg py-0.5 text-[11.5px] capitalize transition-colors ${
                    preferences.labelDensity === lvl
                      ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/55"
                      : "text-orbit-muted hover:text-orbit-text"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sliders: Glow & Cosmic Dust */}
        <div className="space-y-2.5 border-t border-orbit-border/75 pt-3">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="orbit-glow-slider"
                className="text-[12px] text-orbit-secondary"
              >
                Disc & stellar radiance
              </label>
              <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                {Math.round(preferences.glowIntensity * 100)}%
              </span>
            </div>
            <input
              id="orbit-glow-slider"
              type="range"
              min={0.35}
              max={1.35}
              step={0.05}
              value={preferences.glowIntensity}
              onChange={(e) =>
                updatePreferences({ glowIntensity: Number(e.target.value) })
              }
              className="h-1.5 w-full cursor-pointer accent-orbit-accent"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="orbit-dust-slider"
                className="text-[12px] text-orbit-secondary"
              >
                Galactic dust & background stars
              </label>
              <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                {Math.round(preferences.dustDensity * 100)}%
              </span>
            </div>
            <input
              id="orbit-dust-slider"
              type="range"
              min={0.1}
              max={1.2}
              step={0.05}
              value={preferences.dustDensity}
              onChange={(e) =>
                updatePreferences({ dustDensity: Number(e.target.value) })
              }
              className="h-1.5 w-full cursor-pointer accent-orbit-accent"
            />
          </div>
        </div>

        {/* Galaxy Formation Presets */}
        <div className="border-t border-orbit-border/75 pt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-orbit-secondary">
              Galaxy structure
            </span>
            {preferences.mapMode !== "galaxy" && (
              <button
                type="button"
                onClick={() => updatePreferences({ mapMode: "galaxy" })}
                className="text-[11px] text-orbit-nav hover:underline"
              >
                Open Galaxy
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {GALAXY_PRESETS.map((preset) => {
              const active = preferences.galaxyPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    updatePreferences({
                      galaxyPreset: preset.id,
                      mapMode: "galaxy",
                    })
                  }
                  className={`flex flex-col items-start rounded-xl border p-2 text-left transition-colors ${
                    active
                      ? "border-orbit-nav/65 bg-orbit-hover"
                      : "border-orbit-border/70 bg-orbit-elevated/60 hover:bg-orbit-hover/65"
                  }`}
                >
                  <span className="text-[12px] font-medium text-orbit-text">
                    {preset.title}
                  </span>
                  <span className="mt-0.5 text-[10px] leading-snug text-orbit-muted">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Folder & Orphan/Unresolved Filters */}
        <div className="border-t border-orbit-border/75 pt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-orbit-secondary">
              Constellation filters
            </span>
            {preferences.hiddenFolders.length > 0 && (
              <button
                type="button"
                onClick={() => updatePreferences({ hiddenFolders: [] })}
                className="text-[11px] text-orbit-nav hover:underline"
              >
                Show all
              </button>
            )}
          </div>

          <div className="max-h-36 overflow-y-auto space-y-0.5">
            {Object.keys(index.folderCounts).map((folder) => {
              const shown = !preferences.hiddenFolders.includes(folder);
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => toggleFolderVisibility(folder)}
                  aria-pressed={shown}
                  className={`flex h-7 w-full items-center justify-between rounded-lg px-2 text-[12px] transition-colors hover:bg-orbit-elevated ${
                    shown ? "text-orbit-text" : "text-orbit-muted opacity-45"
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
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
              );
            })}
          </div>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                updatePreferences({
                  showUnresolved: !preferences.showUnresolved,
                })
              }
              className={`rounded-lg border px-2 py-1.5 font-mono text-[10.5px] transition-colors ${
                preferences.showUnresolved
                  ? "border-orbit-border bg-orbit-elevated text-orbit-text"
                  : "border-orbit-border/40 bg-orbit-void/60 text-orbit-muted"
              }`}
            >
              Unresolved: {preferences.showUnresolved ? "on" : "off"}
            </button>

            <button
              type="button"
              onClick={() =>
                updatePreferences({ showOrphans: !preferences.showOrphans })
              }
              className={`rounded-lg border px-2 py-1.5 font-mono text-[10.5px] transition-colors ${
                preferences.showOrphans
                  ? "border-orbit-border bg-orbit-elevated text-orbit-text"
                  : "border-orbit-border/40 bg-orbit-void/60 text-orbit-muted"
              }`}
            >
              Orphans: {preferences.showOrphans ? "on" : "off"}
            </button>
          </div>
        </div>

        {/* M1 Pro Scale Benchmark (22, 100, 1k, 5k, 10k) */}
        <div className="border-t border-orbit-border/75 pt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-orbit-secondary">
              <Cpu className="h-3.5 w-3.5 text-orbit-university" strokeWidth={1.6} />
              Scale benchmark
            </span>
            <span className="font-mono text-[11px] tabular-nums text-orbit-university">
              <FrameRate />
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 rounded-xl border border-orbit-border/80 bg-orbit-elevated/80 p-1">
            {(
              [
                { id: "demo", label: "Vault" },
                { id: "100", label: "100" },
                { id: "1000", label: "1k" },
                { id: "5000", label: "5k" },
                { id: "10000", label: "10k" },
              ] as { id: DatasetScale; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDatasetScale(opt.id)}
                className={`h-7 rounded-lg py-0.5 font-mono text-[10.5px] transition-colors ${
                  datasetScale === opt.id
                    ? "bg-orbit-hover font-medium text-orbit-text ring-1 ring-orbit-nav/60"
                    : "text-orbit-muted hover:text-orbit-text"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="mt-2.5 flex cursor-pointer items-center justify-between">
            <span className="text-[11.5px] text-orbit-muted">
              Performance monitor (dev)
            </span>
            <input
              type="checkbox"
              checked={preferences.showPerfMonitor}
              onChange={(e) =>
                updatePreferences({ showPerfMonitor: e.target.checked })
              }
              className="h-3.5 w-3.5 rounded accent-orbit-accent"
            />
          </label>
        </div>
      </div>
    </aside>
  );
}
