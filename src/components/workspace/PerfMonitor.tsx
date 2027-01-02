"use client";

import React, { useSyncExternalStore } from "react";
import { perfTelemetryStore } from "@/lib/spatial/performance";

const STATE_LABELS: Record<string, string> = {
  active: "Active",
  animating: "Animating",
  idle: "Idle",
  paused: "Paused",
  hidden: "Hidden",
};

/**
 * Lightweight developer-only performance overlay.
 * Only mounted when `preferences.showPerfMonitor` is enabled; incurs zero overhead when disabled.
 */
export function PerfMonitor() {
  const t = useSyncExternalStore(
    perfTelemetryStore.subscribeDetailed,
    perfTelemetryStore.getSnapshot,
    perfTelemetryStore.getSnapshot
  );

  const tierLabel = (tName: string) =>
    tName === "local-ai" ? "Local AI" : tName;
  const profileText =
    t.profile === "auto"
      ? `auto→${tierLabel(t.effectiveTier)}`
      : tierLabel(t.profile);

  return (
    <aside
      aria-label="Developer performance monitor"
      className="pointer-events-none fixed bottom-16 left-3.5 z-30 rounded-xl border border-orbit-border/90 bg-orbit-panel/92 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-orbit-secondary backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center gap-2 text-orbit-text">
        <span className="tabular-nums font-medium text-orbit-university">
          {t.fps} FPS
        </span>
        <span className="text-orbit-muted">·</span>
        <span>{STATE_LABELS[t.renderState] ?? t.renderState}</span>
        <span className="text-orbit-muted">·</span>
        <span className="capitalize">{profileText}</span>
        <span className="text-orbit-muted">·</span>
        <span className="tabular-nums">DPR {t.dpr.toFixed(2)}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-orbit-muted tabular-nums">
        {t.rendererKind === "ascii" ? (
          <>
            <span>ASCII</span>
            <span>cells {t.asciiCells ?? 0}</span>
          </>
        ) : (
          <>
            <span>calls {t.drawCalls}</span>
            <span>tris {t.triangles}</span>
            <span>geo {t.geometries}</span>
            <span>tex {t.textures}</span>
          </>
        )}
        {t.jsHeapMiB !== null && <span>heap {t.jsHeapMiB} MiB</span>}
      </div>
    </aside>
  );
}
