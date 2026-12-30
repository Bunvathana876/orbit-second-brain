"use client";

import React from "react";
import { Cpu, RotateCcw, X } from "lucide-react";
import { FrameRate, useOrbit } from "@/context/OrbitContext";
import { folderColor } from "@/lib/markdown/parser";
import { DEFAULT_PREFERENCES } from "@/lib/vault/repository";
import { DatasetScale, GalaxyPreset, TopFolder } from "@/types/orbit";

const PRESETS: { id: GalaxyPreset; title: string; subtitle: string }[] = [
  {
    id: "galaxy",
    title: "Galaxy",
    subtitle: "Dense halo · colored clusters",
  },
  {
    id: "spiral",
    title: "Spiral",
    subtitle: "Clusters coil into arms",
  },
  {
    id: "orbits",
    title: "Orbits",
    subtitle: "Hubs at core · outer rings",
  },
  {
    id: "deep-field",
    title: "Deep field",
    subtitle: "Wide space · deep black",
  },
  {
    id: "minimal",
    title: "Minimal",
    subtitle: "Restrained glow · crisp stars",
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
    setDatasetScale,
  } = useOrbit();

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
      aria-label="Customize universe appearance"
      className="pointer-events-auto absolute right-3.5 top-14 z-30 flex max-h-[calc(100vh-5.5rem)] w-[312px] flex-col rounded-xl bg-orbit-panel/95 ring-1 ring-white/[0.1] backdrop-blur-md shadow-[0_18px_48px_rgba(0,0,0,0.68)]"
    >
      <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2.5">
        <h2 className="text-[13.5px] font-medium text-orbit-ivory">
          Appearance & filters
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              updatePreferences({
                galaxyPreset: DEFAULT_PREFERENCES.galaxyPreset,
                glowIntensity: DEFAULT_PREFERENCES.glowIntensity,
                dustDensity: DEFAULT_PREFERENCES.dustDensity,
                labelDensity: DEFAULT_PREFERENCES.labelDensity,
                autoOrbit: DEFAULT_PREFERENCES.autoOrbit,
                lowPowerMode: DEFAULT_PREFERENCES.lowPowerMode,
                showOrphans: DEFAULT_PREFERENCES.showOrphans,
                showUnresolved: DEFAULT_PREFERENCES.showUnresolved,
                hiddenFolders: [],
              })
            }
            className="flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setCustomizeOpen(false)}
            aria-label="Close appearance panel"
            className="flex h-7 w-7 items-center justify-center rounded-md text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="overflow-y-auto p-3.5 space-y-4 text-[13px]">
        {/* Galaxy Spatial Presets */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-orbit-secondary">
              Galaxy formation preset
            </span>
            {preferences.mapMode !== "galaxy" && (
              <button
                type="button"
                onClick={() => updatePreferences({ mapMode: "galaxy" })}
                className="text-[11px] text-orbit-accent hover:underline"
              >
                Switch to Galaxy
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {PRESETS.map((preset) => {
              const active = preferences.galaxyPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    updatePreferences({
                      galaxyPreset: preset.id,
                      mapMode:
                        preferences.mapMode === "black-hole"
                          ? "galaxy"
                          : preferences.mapMode,
                    })
                  }
                  className={`flex flex-col items-start rounded-lg p-2 text-left transition-colors ${
                    active
                      ? "bg-orbit-hover ring-1 ring-orbit-accent/55"
                      : "bg-orbit-elevated/70 ring-1 ring-white/[0.06] hover:bg-orbit-hover/70"
                  }`}
                >
                  <span className="text-[12.5px] font-medium text-orbit-ivory">
                    {preset.title}
                  </span>
                  <span className="mt-0.5 text-[10.5px] leading-snug text-orbit-muted">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sliders: Glow & Cosmic Dust */}
        <div className="space-y-3 border-t border-white/[0.06] pt-3">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="orbit-glow-slider"
                className="text-[12px] text-orbit-secondary"
              >
                Accretion & star glow
              </label>
              <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                {Math.round(preferences.glowIntensity * 100)}%
              </span>
            </div>
            <input
              id="orbit-glow-slider"
              type="range"
              min={0.25}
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
                Ambient cosmic dust
              </label>
              <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                {Math.round(preferences.dustDensity * 100)}%
              </span>
            </div>
            <input
              id="orbit-dust-slider"
              type="range"
              min={0}
              max={1.2}
              step={0.05}
              value={preferences.dustDensity}
              onChange={(e) =>
                updatePreferences({ dustDensity: Number(e.target.value) })
              }
              className="h-1.5 w-full cursor-pointer accent-orbit-accent"
            />
          </div>

          {/* Label Density */}
          <div>
            <span className="mb-1.5 block text-[12px] text-orbit-secondary">
              Label density
            </span>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-orbit-elevated p-1 ring-1 ring-white/[0.06]">
              {(["minimal", "smart", "all"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => updatePreferences({ labelDensity: lvl })}
                  className={`h-6 rounded-md text-[12px] capitalize transition-colors ${
                    preferences.labelDensity === lvl
                      ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.1]"
                      : "text-orbit-muted hover:text-orbit-text"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Motion & M1 Pro Eco Toggles */}
        <div className="space-y-2 border-t border-white/[0.06] pt-3">
          <label className="flex cursor-pointer items-center justify-between">
            <span className="text-[12.5px] text-orbit-secondary">
              Auto-orbit camera
            </span>
            <input
              type="checkbox"
              checked={preferences.autoOrbit}
              onChange={(e) =>
                updatePreferences({ autoOrbit: e.target.checked })
              }
              className="h-4 w-4 rounded accent-orbit-accent"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between">
            <div>
              <span className="block text-[12.5px] text-orbit-secondary">
                Low-power mode (M1 Pro Eco)
              </span>
              <span className="block text-[11px] text-orbit-muted">
                Reduces particles, trails, and pixel ratio
              </span>
            </div>
            <input
              type="checkbox"
              checked={preferences.lowPowerMode}
              onChange={(e) =>
                updatePreferences({ lowPowerMode: e.target.checked })
              }
              className="h-4 w-4 rounded accent-orbit-accent"
            />
          </label>
        </div>

        {/* Folder Filter Checkboxes (matches 00:25 in reference video) */}
        <div className="border-t border-white/[0.06] pt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-medium text-orbit-secondary">
              Filter constellations
            </span>
            {preferences.hiddenFolders.length > 0 && (
              <button
                type="button"
                onClick={() => updatePreferences({ hiddenFolders: [] })}
                className="text-[11px] text-orbit-accent hover:underline"
              >
                Show all
              </button>
            )}
          </div>

          <div className="space-y-1">
            {Object.keys(index.folderCounts).map((folder) => {
              const shown = !preferences.hiddenFolders.includes(folder);
              return (
                <button
                  key={folder}
                  type="button"
                  onClick={() => toggleFolderVisibility(folder)}
                  aria-pressed={shown}
                  className={`flex h-7 w-full items-center justify-between rounded-md px-2 text-[12.5px] transition-colors hover:bg-orbit-elevated ${
                    shown ? "text-orbit-text" : "text-orbit-muted opacity-50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: folderColor(folder) }}
                    />
                    <span>{folder}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-orbit-muted">
                    {index.folderCounts[folder] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() =>
                updatePreferences({
                  showUnresolved: !preferences.showUnresolved,
                })
              }
              className={`rounded-md px-2 py-1.5 font-mono text-[11px] ring-1 transition-colors ${
                preferences.showUnresolved
                  ? "bg-orbit-elevated text-orbit-text ring-white/[0.08]"
                  : "bg-orbit-void/60 text-orbit-muted ring-white/[0.04]"
              }`}
            >
              Unresolved: {preferences.showUnresolved ? "shown" : "hidden"}
            </button>

            <button
              type="button"
              onClick={() =>
                updatePreferences({ showOrphans: !preferences.showOrphans })
              }
              className={`rounded-md px-2 py-1.5 font-mono text-[11px] ring-1 transition-colors ${
                preferences.showOrphans
                  ? "bg-orbit-elevated text-orbit-text ring-white/[0.08]"
                  : "bg-orbit-void/60 text-orbit-muted ring-white/[0.04]"
              }`}
            >
              Orphans: {preferences.showOrphans ? "shown" : "hidden"}
            </button>
          </div>
        </div>

        {/* M1 Pro Stress-Test Scale Selector (Section 4 Acceptance Checklist) */}
        <div className="border-t border-white/[0.06] pt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-orbit-secondary">
              <Cpu className="h-3.5 w-3.5 text-orbit-university" strokeWidth={1.5} />
              Performance benchmark
            </span>
            <span className="font-mono text-[11px] tabular-nums text-orbit-university">
              <FrameRate />
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-orbit-elevated p-1 ring-1 ring-white/[0.06]">
            {(
              [
                { id: "demo", label: "My vault" },
                { id: "100", label: "100 notes" },
                { id: "1000", label: "1,000" },
                { id: "5000", label: "5,000" },
              ] as { id: DatasetScale; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDatasetScale(opt.id)}
                className={`h-6 rounded-md font-mono text-[11px] transition-colors ${
                  datasetScale === opt.id
                    ? "bg-orbit-hover font-medium text-orbit-ivory ring-1 ring-white/[0.1]"
                    : "text-orbit-muted hover:text-orbit-text"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
