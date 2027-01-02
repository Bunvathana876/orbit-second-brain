"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useOrbit } from "@/context/OrbitContext";
import {
  getSharedAsciiAtlas,
  renderAsciiSky,
} from "@/lib/ascii/atlas";
import {
  BlackHoleField,
  buildBlackHoleField,
  drawBlackHoleField,
} from "@/lib/ascii/blackHole";
import {
  buildGalaxyField,
  drawGalaxyField,
  GalaxyField,
} from "@/lib/ascii/galaxy";
import {
  AsciiGraphCamera,
  drawAsciiGraph,
  ProjectedAsciiPoint,
} from "@/lib/ascii/graph";
import { folderColor } from "@/lib/markdown/parser";
import { computeSpatialLayout } from "@/lib/spatial/layouts";
import {
  ASCII_QUALITY_PRESETS,
  AutoTierController,
  perfTelemetryStore,
} from "@/lib/spatial/performance";
import type {
  EffectiveQualityTier,
  IndexedNote,
  MapMode,
  RenderActivityState,
  TopFolder,
} from "@/types/orbit";

declare global {
  interface Window {
    __orbitAsciiMetrics?: {
      drawCount: number;
      totalDrawMs: number;
      lastDrawMs: number;
      activeCells: number;
      canvasW: number;
      canvasH: number;
      mode: MapMode;
      profile: string;
    };
  }
}

interface Box2D {
  l: number;
  t: number;
  r: number;
  b: number;
}

function overlapsAny(box: Box2D, placed: Box2D[]): boolean {
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    if (box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t) {
      return true;
    }
  }
  return false;
}

interface AsciiCamState {
  zoom: number;
  targetZoom: number;
  tilt: number;
  targetTilt: number;
  squash: number;
  targetSquash: number;
  yaw: number;
  targetYaw: number;
  pitch: number;
  targetPitch: number;
  panX: number;
  targetPanX: number;
  panY: number;
  targetPanY: number;
}

function defaultCamForMode(mode: MapMode): AsciiCamState {
  const pitch = mode === "graph" ? 0.32 : 0;
  return {
    zoom: 1,
    targetZoom: 1,
    tilt: 0,
    targetTilt: 0,
    squash: 1,
    targetSquash: 1,
    yaw: 0,
    targetYaw: 0,
    pitch,
    targetPitch: pitch,
    panX: 0,
    targetPanX: 0,
    panY: 0,
    targetPanY: 0,
  };
}

interface MarkerPin {
  key: string;
  kind: "folder" | "note";
  id: string;
  label: string;
  sublabel?: string;
  ariaLabel: string;
  path?: string;
  x: number;
  y: number;
  alignRight: boolean;
  accent: string;
  active: boolean;
  dimmed: boolean;
}

interface PerformanceMemoryLike {
  usedJSHeapSize?: number;
}

export const AsciiUniverseCanvas = React.memo(function AsciiUniverseCanvas({
  covered,
}: {
  covered: boolean;
}) {
  const {
    visibleNotes,
    index,
    favorites,
    preferences,
    selectedNoteId,
    selectedFolder,
    hoveredNoteId,
    focusedAnchorId,
    focusedFolder,
    directNeighborIds,
    focusedNeighborIds,
    controlsHidden,
    customizeOpen,
    drawerOpen,
    isTabHidden,
    prefersReducedMotion,
    effectiveMotionPaused,
    focusTransitionSeq,
    cameraPresetSignal,
    restorePoseSignal,
    recenterSignal,
    zoomDeltaSignal,
    liveCameraPoseRef,
    setHoveredNoteId,
    selectStar,
    openNoteInDrawer,
    selectFolder,
    focusNote,
    focusFolder,
  } = useOrbit();

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bloomCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [autoTier, setAutoTier] = useState<EffectiveQualityTier>("balanced");
  const autoControllerRef = useRef<AutoTierController | null>(null);
  if (!autoControllerRef.current) {
    autoControllerRef.current = new AutoTierController();
  }

  const effectiveTier: EffectiveQualityTier =
    preferences.performanceProfile === "auto"
      ? autoTier
      : preferences.performanceProfile;
  const asciiPreset = ASCII_QUALITY_PRESETS[effectiveTier];

  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [markers, setMarkers] = useState<MarkerPin[]>([]);
  const [zoomPct, setZoomPct] = useState(100);

  // Precomputed typed-array fields cached across animation frames
  const bhFieldRef = useRef<BlackHoleField | null>(null);
  const galFieldRef = useRef<GalaxyField | null>(null);
  const fieldKeyRef = useRef("");
  const skyKeyRef = useRef("");
  const projectedGraphRef = useRef<Map<string, ProjectedAsciiPoint>>(new Map());
  const projectedGhostRef = useRef<Map<string, ProjectedAsciiPoint>>(new Map());

  const camRef = useRef<AsciiCamState>(defaultCamForMode(preferences.mapMode));
  const perModeCamRef = useRef<Partial<Record<MapMode, AsciiCamState>>>({});
  const prevModeRef = useRef<MapMode>(preferences.mapMode);

  const phaseRef = useRef(0);
  const lastFrameTimeRef = useRef(0);
  const lastWallDrawRef = useRef(0);
  const draggingRef = useRef<{
    x: number;
    y: number;
    moved: boolean;
    shift: boolean;
  } | null>(null);
  const dirtyRef = useRef(true);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const idleZeroTimerRef = useRef<number | null>(null);

  const lastRecenterSeqRef = useRef(0);
  const lastZoomSeqRef = useRef(0);
  const lastPresetSeqRef = useRef(0);
  const lastRestoreSeqRef = useRef(0);
  const lastFocusSeqRef = useRef(0);

  const layoutNotes = useMemo(() => {
    const hidden = new Set(preferences.hiddenFolders);
    return index.spatialNotes.filter(
      (n) => !hidden.has(n.folder) && (preferences.showOrphans || !n.isOrphan)
    );
  }, [index.spatialNotes, preferences.hiddenFolders, preferences.showOrphans]);

  const currentLayout = useMemo(
    () =>
      computeSpatialLayout(
        preferences.mapMode,
        preferences.galaxyPreset,
        layoutNotes,
        index.edges,
        index.unresolvedNodes,
        {
          focusedNoteId:
            preferences.mapMode === "graph" ? focusedAnchorId : null,
          neighborDepth: preferences.neighborDepth,
        }
      ),
    [
      focusedAnchorId,
      index.edges,
      index.unresolvedNodes,
      layoutNotes,
      preferences.galaxyPreset,
      preferences.mapMode,
      preferences.neighborDepth,
    ]
  );

  const favSet = useMemo(() => new Set(favorites), [favorites]);

  const isHiddenOrCovered =
    preferences.listViewFallback || isTabHidden || covered;

  const inspectorVisible =
    !controlsHidden && !drawerOpen && Boolean(selectedNoteId || selectedFolder);
  const navigatorVisible =
    !controlsHidden && !preferences.sidebarCollapsed && !preferences.focusMode;

  const safeInsets = useMemo(
    () => ({
      left: navigatorVisible && viewport.w >= 1024 ? 244 : 18,
      right: (inspectorVisible || customizeOpen) && viewport.w >= 640 ? 324 : 18,
      top: controlsHidden ? 18 : 68,
      bottom:
        viewport.w < 640 && inspectorVisible
          ? Math.round(viewport.h * 0.44)
          : controlsHidden
            ? 18
            : 68,
    }),
    [controlsHidden, customizeOpen, inspectorVisible, navigatorVisible, viewport.h, viewport.w]
  );

  // Store latest render inputs in a ref so the single demand-driven scheduler never
  // creates competing timers or stale closures.
  const renderInputRef = useRef({
    viewport,
    preferences,
    effectiveTier,
    asciiPreset,
    visibleNotes,
    edges: index.edges,
    unresolvedNodes: index.unresolvedNodes,
    currentLayout,
    favSet,
    selectedNoteId,
    selectedFolder,
    hoveredNoteId,
    focusedAnchorId,
    focusedFolder,
    directNeighborIds,
    focusedNeighborIds,
    controlsHidden,
    customizeOpen,
    drawerOpen,
    isHiddenOrCovered,
    effectiveMotionPaused,
    prefersReducedMotion,
    navigatorVisible,
    inspectorVisible,
    safeInsets,
  });
  renderInputRef.current = {
    viewport,
    preferences,
    effectiveTier,
    asciiPreset,
    visibleNotes,
    edges: index.edges,
    unresolvedNodes: index.unresolvedNodes,
    currentLayout,
    favSet,
    selectedNoteId,
    selectedFolder,
    hoveredNoteId,
    focusedAnchorId,
    focusedFolder,
    directNeighborIds,
    focusedNeighborIds,
    controlsHidden,
    customizeOpen,
    drawerOpen,
    isHiddenOrCovered,
    effectiveMotionPaused,
    prefersReducedMotion,
    navigatorVisible,
    inspectorVisible,
    safeInsets,
  };

  // ResizeObserver for crisp high-DPI Canvas 2D rendering across desktop & mobile viewports
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const syncSize = () => {
      const w = Math.max(1, Math.round(el.clientWidth));
      const h = Math.max(1, Math.round(el.clientHeight));
      setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cleanup offscreen buffers & reset telemetry on unmount (e.g., switching to Cinematic 3D or List view)
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (idleZeroTimerRef.current !== null) {
        window.clearTimeout(idleZeroTimerRef.current);
      }
      if (skyCanvasRef.current) {
        skyCanvasRef.current.width = 0;
        skyCanvasRef.current.height = 0;
        skyCanvasRef.current = null;
      }
      if (bloomCanvasRef.current) {
        bloomCanvasRef.current.width = 0;
        bloomCanvasRef.current.height = 0;
        bloomCanvasRef.current = null;
      }
      bhFieldRef.current = null;
      galFieldRef.current = null;
      if (perfTelemetryStore.hasSubscribers()) {
        perfTelemetryStore.publish({
          fps: 0,
          renderState: "hidden",
          rendererKind: "ascii",
          asciiCells: 0,
        });
      }
    };
  }, []);

  // Helper to compute real Orbit folder & note pins without collisions
  const computeOverlayMarkers = useRef<() => void>(() => {});
  computeOverlayMarkers.current = () => {
    const inp = renderInputRef.current;
    const { w, h } = inp.viewport;
    if (w < 10 || h < 10 || inp.isHiddenOrCovered) {
      setMarkers([]);
      return;
    }

    const cam = camRef.current;
    const mapMode = inp.preferences.mapMode;
    const sidebarShift =
      inp.navigatorVisible && w >= 1024 && mapMode !== "graph" ? 92 : 0;
    const rightPanelShift =
      (inp.inspectorVisible || inp.customizeOpen) && w >= 1024 && mapMode !== "graph"
        ? -72
        : 0;
    const mobileSheetShift =
      w < 640 && h > w && inp.inspectorVisible ? -h * 0.14 : 0;
    const cx = w / 2 + sidebarShift + rightPanelShift + cam.panX;
    const cy = h * 0.496 + mobileSheetShift + cam.panY;
    const minX = inp.safeInsets.left;
    const maxX = Math.max(minX + 120, w - inp.safeInsets.right);
    const minY = inp.safeInsets.top;
    const maxY = Math.max(minY + 120, h - inp.safeInsets.bottom);

    const modeAccent = mapMode === "galaxy" ? "#91e7ff" : "#ffbe81";
    const placed: Box2D[] = [];
    const nextPins: MarkerPin[] = [];

    if (mapMode === "black-hole" || mapMode === "galaxy") {
      // Reserve central Black Hole event horizon / Galaxy nucleus so pins never block the centerpiece
      const baseR =
        mapMode === "galaxy"
          ? Math.min(0.485 * w, 0.5 * h)
          : Math.min(0.19 * w, 0.211 * h);
      const centerExclusion = baseR * cam.zoom * (mapMode === "galaxy" ? 0.65 : 1.05);
      placed.push({
        l: cx - centerExclusion,
        t: cy - centerExclusion * 0.85,
        r: cx + centerExclusion,
        b: cy + centerExclusion * 0.85,
      });

      // Position Orbit's REAL folder constellations cleanly in dark space flanks
      // (avoiding the tilted Black Hole equatorial disc and narrow mobile center band)
      const anchors = inp.currentLayout.clusterAnchors.filter((a) => a.count > 0);
      const count = anchors.length;
      const half = Math.ceil(count / 2);
      const usableW = maxX - minX;
      const usableH = maxY - minY;
      const isNarrow = w < 640;
      const leftX = Math.max(
        minX + 34,
        cx - Math.min(usableW * (isNarrow ? 0.34 : 0.41), baseR * (mapMode === "galaxy" ? 1.32 : 2.35))
      );
      const rightX = Math.min(
        maxX - 34,
        cx + Math.min(usableW * (isNarrow ? 0.34 : 0.41), baseR * (mapMode === "galaxy" ? 1.32 : 2.35))
      );

      for (let i = 0; i < count; i++) {
        const cluster = anchors[i];
        const onRight = i >= half;
        const sideIdx = onRight ? i - half : i;
        const sideTotal = onRight ? count - half : half;
        let tY: number;
        if (sideTotal === 3 && (mapMode === "black-hole" || isNarrow)) {
          // Keep middle pins cleanly above/below the tilted equatorial disc & mobile center
          tY = onRight
            ? [0.14, 0.72, 0.89][sideIdx]
            : [0.12, 0.30, 0.86][sideIdx];
        } else {
          const t = sideTotal <= 1 ? 0.5 : sideIdx / (sideTotal - 1);
          tY = 0.18 + t * 0.66;
        }
        const staggerX = (sideIdx % 2 === 0 ? -1 : 1) * Math.min(20, usableW * 0.025);
        let px = (onRight ? rightX : leftX) + staggerX + cam.tilt * 28;
        let py = minY + usableH * tY;
        px = Math.max(minX + 34, Math.min(maxX - 34, px));
        py = Math.max(minY + 34, Math.min(maxY - 26, py));

        const alignRight = onRight;
        const labelW = Math.min(138, Math.max(58, cluster.folder.length * 7 + 34));
        const box: Box2D = alignRight
          ? { l: px - labelW - 22, t: py - 38, r: px + 18, b: py + 18 }
          : { l: px - 18, t: py - 38, r: px + labelW + 22, b: py + 18 };
        if (overlapsAny(box, placed) && i >= 6) continue;
        placed.push(box);

        const active =
          inp.selectedFolder === cluster.folder ||
          inp.focusedFolder === cluster.folder;
        nextPins.push({
          key: `folder:${cluster.folder}`,
          kind: "folder",
          id: cluster.folder,
          label: cluster.folder,
          sublabel: String(cluster.count),
          ariaLabel: `Folder ${cluster.folder}, ${cluster.count} notes`,
          x: px,
          y: py,
          alignRight,
          accent: active ? modeAccent : folderColor(cluster.folder as TopFolder),
          active,
          dimmed:
            Boolean(inp.selectedFolder || inp.focusedFolder) && !active,
        });
      }

      // Reveal real note markers when a note/folder is selected, focused, hovered, or zoomed in
      const activeFolder = inp.selectedFolder ?? inp.focusedFolder;
      const focusNoteId = inp.selectedNoteId ?? inp.focusedAnchorId ?? inp.hoveredNoteId;
      const showNotes =
        inp.preferences.labelDensity !== "minimal" &&
        (Boolean(activeFolder || focusNoteId) || cam.zoom >= 1.25);

      if (showNotes) {
        const candidates: IndexedNote[] = [];
        for (const n of inp.visibleNotes) {
          if (
            n.id === inp.selectedNoteId ||
            n.id === inp.focusedAnchorId ||
            n.id === inp.hoveredNoteId ||
            (activeFolder && n.folder === activeFolder) ||
            (focusNoteId && inp.directNeighborIds.has(n.id))
          ) {
            candidates.push(n);
          }
        }
        if (candidates.length === 0 && cam.zoom >= 1.25) {
          candidates.push(
            ...inp.visibleNotes
              .slice()
              .sort((a, b) => b.degree - a.degree)
              .slice(0, 8)
          );
        }
        candidates.sort((a, b) => {
          const score = (n: IndexedNote) =>
            (n.id === inp.selectedNoteId ? 1000 : 0) +
            (n.id === inp.hoveredNoteId ? 900 : 0) +
            (n.id === inp.focusedAnchorId ? 850 : 0) +
            (inp.directNeighborIds.has(n.id) ? 300 : 0) +
            n.degree;
          return score(b) - score(a);
        });

        const maxNotePins = w < 640 ? 4 : 10;
        let placedNotes = 0;
        for (const note of candidates) {
          if (placedNotes >= maxNotePins) break;
          const pos3 = inp.currentLayout.notePositions[note.id] ?? [0, 0, 0];
          const nx = cx + pos3[0] * (baseR * 0.145 * cam.zoom);
          const ny = cy - pos3[1] * (baseR * 0.145 * cam.zoom) + pos3[2] * (baseR * 0.04 * cam.zoom);
          const px = Math.max(minX + 34, Math.min(maxX - 34, nx));
          const py = Math.max(minY + 34, Math.min(maxY - 34, ny));
          const alignRight = px > cx;
          const labelW = Math.min(156, Math.max(54, note.title.length * 6.8 + 18));
          const box: Box2D = alignRight
            ? { l: px - labelW - 18, t: py - 34, r: px + 16, b: py + 16 }
            : { l: px - 16, t: py - 34, r: px + labelW + 18, b: py + 16 };
          const mustShow =
            note.id === inp.selectedNoteId ||
            note.id === inp.hoveredNoteId ||
            note.id === inp.focusedAnchorId;
          if (!mustShow && overlapsAny(box, placed)) continue;
          placed.push(box);
          placedNotes++;

          nextPins.push({
            key: `note:${note.id}`,
            kind: "note",
            id: note.id,
            label: note.title,
            ariaLabel: `Note ${note.path}`,
            path: note.path,
            x: px,
            y: py,
            alignRight,
            accent: mustShow ? modeAccent : folderColor(note.folder),
            active: note.id === inp.selectedNoteId || note.id === inp.focusedAnchorId,
            dimmed: false,
          });
        }
      }
    } else {
      // Graph mode: place collision-culled interactive labels directly on projected real note nodes
      const hasFocus = Boolean(inp.selectedNoteId || inp.focusedAnchorId);
      const scored = inp.visibleNotes
        .map((note) => {
          const isSelected = note.id === inp.selectedNoteId;
          const isHovered = note.id === inp.hoveredNoteId;
          const isFocused = note.id === inp.focusedAnchorId;
          const isDirect = hasFocus && inp.directNeighborIds.has(note.id);
          const isNeighbor = hasFocus && inp.focusedNeighborIds.has(note.id);
          const priority =
            (isSelected ? 2000 : 0) +
            (isHovered ? 1500 : 0) +
            (isFocused ? 1200 : 0) +
            (isDirect ? 400 : 0) +
            (isNeighbor ? 120 : 0) +
            note.degree * 3 +
            (inp.favSet.has(note.id) ? 10 : 0);
          return { note, priority, isSelected, isHovered, isFocused, isDirect, isNeighbor };
        })
        .sort((a, b) => b.priority - a.priority);

      const budget =
        inp.preferences.labelDensity === "minimal"
          ? hasFocus
            ? 6
            : 0
          : w < 640
            ? 8
            : inp.preferences.labelDensity === "all" && inp.visibleNotes.length <= 40
              ? 28
              : 16;

      let shown = 0;
      for (const item of scored) {
        const mustShow = item.isSelected || item.isHovered || item.isFocused;
        if (!mustShow && shown >= budget) break;
        const pt = projectedGraphRef.current.get(item.note.id);
        if (!pt?.visible) continue;
        if (pt.x < minX || pt.x > maxX || pt.y < minY || pt.y > maxY) {
          if (!item.isSelected) continue;
        }
        const px = Math.max(minX + 24, Math.min(maxX - 24, pt.x));
        const py = Math.max(minY + 28, Math.min(maxY - 24, pt.y));
        const alignRight = px > cx;
        const labelW = Math.min(164, Math.max(52, item.note.title.length * 6.8 + 18));
        const box: Box2D = alignRight
          ? { l: px - labelW - 14, t: py - 30, r: px + 14, b: py + 12 }
          : { l: px - 14, t: py - 30, r: px + labelW + 14, b: py + 12 };
        if (!mustShow && overlapsAny(box, placed)) continue;
        placed.push(box);
        shown++;

        nextPins.push({
          key: `gnote:${item.note.id}`,
          kind: "note",
          id: item.note.id,
          label: item.note.title,
          ariaLabel: item.isSelected
            ? `Open graph note ${item.note.path}`
            : `Select note ${item.note.path}`,
          path: item.note.path,
          x: px,
          y: py,
          alignRight,
          accent:
            item.isSelected || item.isFocused
              ? "#ffbe81"
              : folderColor(item.note.folder),
          active: item.isSelected || item.isFocused,
          dimmed: hasFocus && !item.isSelected && !item.isFocused && !item.isDirect && !item.isHovered,
        });
      }
    }

    setMarkers(nextPins);
  };

  // Core synchronous Canvas 2D draw step (invoked ONLY by the demand scheduler)
  const renderOnce = useRef<(nowMs: number) => { moving: boolean; drawMs: number }>(
    () => ({ moving: false, drawMs: 0 })
  );
  renderOnce.current = (nowMs: number) => {
    const inp = renderInputRef.current;
    const canvas = canvasRef.current;
    const atlas = getSharedAsciiAtlas();
    const { w, h } = inp.viewport;
    if (!canvas || !atlas || w < 4 || h < 4 || inp.isHiddenOrCovered) {
      return { moving: false, drawMs: 0 };
    }

    const tStart = performance.now();
    const dpr = Math.min(
      inp.asciiPreset.dprCap,
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1
    );
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return { moving: false, drawMs: 0 };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Smoothly damp camera targets
    const dtSec =
      lastFrameTimeRef.current > 0
        ? Math.min(0.12, Math.max(0.004, (nowMs - lastFrameTimeRef.current) / 1000))
        : 0.016;
    lastFrameTimeRef.current = nowMs;

    const cam = camRef.current;
    const damp = (cur: number, tgt: number) => {
      const next = cur + (tgt - cur) * (1 - Math.exp(-9.5 * dtSec));
      return Math.abs(tgt - next) < 0.0015 ? tgt : next;
    };
    cam.zoom = damp(cam.zoom, cam.targetZoom);
    cam.tilt = damp(cam.tilt, cam.targetTilt);
    cam.squash = damp(cam.squash, cam.targetSquash);
    cam.yaw = damp(cam.yaw, cam.targetYaw);
    cam.pitch = damp(cam.pitch, cam.targetPitch);
    cam.panX = damp(cam.panX, cam.targetPanX);
    cam.panY = damp(cam.panY, cam.targetPanY);

    const moving =
      Boolean(draggingRef.current) ||
      cam.zoom !== cam.targetZoom ||
      cam.tilt !== cam.targetTilt ||
      cam.squash !== cam.targetSquash ||
      cam.yaw !== cam.targetYaw ||
      cam.pitch !== cam.targetPitch ||
      cam.panX !== cam.targetPanX ||
      cam.panY !== cam.targetPanY;

    // Sync liveCameraPoseRef so Orbit's Back view history restores exact ASCII camera pose
    liveCameraPoseRef.current = {
      position: [cam.yaw, cam.pitch, cam.zoom],
      target: [cam.panX, cam.panY, cam.tilt],
    };

    const mapMode = inp.preferences.mapMode;
    const sidebarShift =
      inp.navigatorVisible && w >= 1024 && mapMode !== "graph" ? 92 : 0;
    const rightPanelShift =
      (inp.inspectorVisible || inp.customizeOpen) && w >= 1024 && mapMode !== "graph"
        ? -72
        : 0;
    const mobileSheetShift =
      w < 640 && h > w && inp.inspectorVisible ? -h * 0.14 : 0;
    const cx = w / 2 + sidebarShift + rightPanelShift + cam.panX;
    const cy = h * 0.496 + mobileSheetShift + cam.panY;

    const baseR =
      mapMode === "galaxy"
        ? Math.min(0.485 * w, 0.5 * h)
        : Math.min(0.19 * w, 0.211 * h);
    const r = baseR * cam.zoom;

    const userDensityFactor =
      inp.preferences.asciiDensity === "high"
        ? 0.86
        : inp.preferences.asciiDensity === "low"
          ? 1.24
          : 1.0;
    const step =
      Math.max(3.6, w / 275, Math.min(w, h) / 135) *
      Math.sqrt(cam.zoom) *
      (userDensityFactor / inp.asciiPreset.densityScale);

    // 1. Cached static starfield offscreen canvas (rebuilt ONLY on size/zoom/mode/dust change)
    if (!skyCanvasRef.current) {
      skyCanvasRef.current = document.createElement("canvas");
    }
    const skyCanvas = skyCanvasRef.current;
    const skyKey = `${targetW}x${targetH}:${cx.toFixed(1)}:${cy.toFixed(1)}:${r.toFixed(1)}:${mapMode}:${inp.preferences.dustDensity.toFixed(2)}:${cam.tilt.toFixed(3)}`;
    if (skyKeyRef.current !== skyKey) {
      skyCanvas.width = targetW;
      skyCanvas.height = targetH;
      const skyCtx = skyCanvas.getContext("2d");
      if (skyCtx) {
        skyCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderAsciiSky(
          skyCtx,
          w,
          h,
          cx,
          cy,
          r,
          mapMode,
          inp.preferences.dustDensity,
          cam.tilt
        );
      }
      skyKeyRef.current = skyKey;
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.drawImage(skyCanvas, 0, 0, w, h);

    // 2. Low-resolution bloom offscreen canvas for Black Hole & Galaxy
    if (!bloomCanvasRef.current) {
      bloomCanvasRef.current = document.createElement("canvas");
    }
    const bloomCanvas = bloomCanvasRef.current;
    const bw = Math.max(1, Math.ceil(w * inp.asciiPreset.bloomScale));
    const bh = Math.max(1, Math.ceil(h * inp.asciiPreset.bloomScale));
    if (bloomCanvas.width !== bw || bloomCanvas.height !== bh) {
      bloomCanvas.width = bw;
      bloomCanvas.height = bh;
    }
    const bloomCtx = bloomCanvas.getContext("2d");

    // Advance elapsed-time animation phase only when motion is allowed
    const canAnimateAmbient =
      !inp.effectiveMotionPaused &&
      inp.asciiPreset.ambientAnimation &&
      mapMode !== "graph" &&
      !(inp.drawerOpen && inp.effectiveTier === "local-ai");
    if (canAnimateAmbient) {
      // Exact approved V2 cadence: Galaxy ~0.152 rad/s, Black Hole ~0.96 rad/s
      phaseRef.current += dtSec * (mapMode === "galaxy" ? 0.152 : 0.96);
    }

    let activeCells = 0;
    const fieldKey = `${w}x${h}:${cx.toFixed(1)}:${cy.toFixed(1)}:${r.toFixed(1)}:${step.toFixed(2)}:${mapMode}:${inp.preferences.galaxyPreset}:${cam.tilt.toFixed(3)}:${cam.squash.toFixed(3)}:${inp.preferences.dustDensity.toFixed(2)}`;

    if (mapMode === "black-hole") {
      if (fieldKeyRef.current !== fieldKey || !bhFieldRef.current) {
        bhFieldRef.current = buildBlackHoleField(
          w,
          h,
          cx,
          cy,
          r,
          step,
          cam.tilt,
          inp.preferences.dustDensity
        );
        galFieldRef.current = null;
        fieldKeyRef.current = fieldKey;
      }
      activeCells = drawBlackHoleField(
        ctx,
        bloomCtx,
        bloomCanvas,
        atlas,
        bhFieldRef.current,
        phaseRef.current,
        inp.preferences.glowIntensity,
        inp.asciiPreset.bloomScale,
        inp.asciiPreset.bloomBlurPx
      );
    } else if (mapMode === "galaxy") {
      if (fieldKeyRef.current !== fieldKey || !galFieldRef.current) {
        galFieldRef.current = buildGalaxyField(
          w,
          h,
          cx,
          cy,
          r,
          step,
          inp.preferences.galaxyPreset,
          cam.tilt,
          cam.squash,
          inp.preferences.dustDensity
        );
        bhFieldRef.current = null;
        fieldKeyRef.current = fieldKey;
      }
      activeCells = drawGalaxyField(
        ctx,
        bloomCtx,
        bloomCanvas,
        atlas,
        galFieldRef.current,
        phaseRef.current,
        inp.preferences.glowIntensity,
        inp.asciiPreset.bloomScale,
        inp.asciiPreset.bloomBlurPx
      );
    } else {
      bhFieldRef.current = null;
      galFieldRef.current = null;
      fieldKeyRef.current = "";
      const graphCam: AsciiGraphCamera = {
        yaw: cam.yaw,
        pitch: cam.pitch,
        zoom: cam.zoom,
        panX: cam.panX,
        panY: cam.panY,
      };
      activeCells = drawAsciiGraph({
        ctx,
        atlas,
        w,
        h,
        cx: w / 2,
        cy: h / 2,
        cam: graphCam,
        notes: inp.visibleNotes,
        edges: inp.edges,
        unresolvedNodes: inp.unresolvedNodes,
        layout: inp.currentLayout,
        favorites: inp.favSet,
        selectedNoteId: inp.selectedNoteId,
        selectedFolder: inp.selectedFolder,
        hoveredNoteId: inp.hoveredNoteId,
        focusedAnchorId: inp.focusedAnchorId,
        focusedFolder: inp.focusedFolder,
        directNeighborIds: inp.directNeighborIds,
        focusedNeighborIds: inp.focusedNeighborIds,
        showOrbitalGuides: inp.preferences.showOrbitalGuides,
        showUnresolved: inp.preferences.showUnresolved,
        glowIntensity: inp.preferences.glowIntensity,
        projectedOut: projectedGraphRef.current,
        unresolvedProjectedOut: projectedGhostRef.current,
      });
    }

    // Update overlay pins when geometry/camera/selection changed
    if (dirtyRef.current || moving) {
      computeOverlayMarkers.current();
    }
    dirtyRef.current = false;

    const drawMs = performance.now() - tStart;
    lastWallDrawRef.current = nowMs;

    // Expose honest Canvas 2D ASCII instrumentation for benchmark harnesses
    if (typeof window !== "undefined") {
      const m = (window.__orbitAsciiMetrics ??= {
        drawCount: 0,
        totalDrawMs: 0,
        lastDrawMs: 0,
        activeCells: 0,
        canvasW: 0,
        canvasH: 0,
        mode: mapMode,
        profile: inp.preferences.performanceProfile,
      });
      m.drawCount += 1;
      m.totalDrawMs += drawMs;
      m.lastDrawMs = drawMs;
      m.activeCells = activeCells;
      m.canvasW = targetW;
      m.canvasH = targetH;
      m.mode = mapMode;
      m.profile = inp.preferences.performanceProfile;
    }

    return { moving, drawMs };
  };

  // Single coordinated demand-driven scheduler
  const requestFrameRef = useRef<() => void>(() => {});
  useEffect(() => {
    let stopped = false;
    let frameCount = 0;
    let sampleStart = 0;
    let cpuAccum = 0;

    const clearPending = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const publishTelemetry = (
      fps: number,
      state: RenderActivityState,
      activeCells?: number
    ) => {
      if (!perfTelemetryStore.hasSubscribers()) return;
      const inp = renderInputRef.current;
      const dpr = Math.min(
        inp.asciiPreset.dprCap,
        typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1
      );
      const detailed = perfTelemetryStore.hasDetailedSubscribers();
      const perfMem = detailed
        ? (performance as Performance & { memory?: PerformanceMemoryLike }).memory
        : undefined;
      perfTelemetryStore.publish({
        fps,
        profile: inp.preferences.performanceProfile,
        effectiveTier: inp.effectiveTier,
        renderState: state,
        dpr: Number(dpr.toFixed(2)),
        rendererKind: "ascii",
        ...(activeCells !== undefined ? { asciiCells: activeCells } : {}),
        ...(detailed
          ? {
              drawCalls: 1,
              triangles: 0,
              geometries: 0,
              textures: 0,
              jsHeapMiB:
                typeof perfMem?.usedJSHeapSize === "number"
                  ? Number((perfMem.usedJSHeapSize / 1048576).toFixed(1))
                  : null,
            }
          : {}),
      });
    };

    const stepLoop = () => {
      if (stopped) return;
      rafRef.current = null;
      const inp = renderInputRef.current;
      if (inp.isHiddenOrCovered) {
        clearPending();
        publishTelemetry(0, "hidden", 0);
        return;
      }

      const now = performance.now();
      const { moving, drawMs } = renderOnce.current(now);

      if (sampleStart === 0) sampleStart = now;
      frameCount += 1;
      cpuAccum += drawMs;

      const elapsed = now - sampleStart;
      if (elapsed >= 750) {
        const fps = Math.round((frameCount * 1000) / elapsed);
        const avgDrawMs = cpuAccum / Math.max(1, frameCount);
        if (inp.preferences.performanceProfile === "auto" && autoControllerRef.current) {
          const next = autoControllerRef.current.evaluate({
            avgFrameRenderMs: avgDrawMs,
            prefersReducedMotion: inp.prefersReducedMotion,
            lowBattery: false,
            nowMs: now,
          });
          if (next !== inp.effectiveTier) setAutoTier(next);
        }
        const cells = window.__orbitAsciiMetrics?.activeCells ?? 0;
        publishTelemetry(fps, moving ? "active" : "animating", cells);
        frameCount = 0;
        cpuAccum = 0;
        sampleStart = now;
      }

      // Compute next target FPS
      let targetFps = 0;
      let nextState: RenderActivityState = "idle";
      if (moving) {
        targetFps = inp.asciiPreset.interactionFps;
        nextState = "active";
      } else if (inp.effectiveMotionPaused) {
        targetFps = 0;
        nextState = "paused";
      } else if (
        !inp.asciiPreset.ambientAnimation ||
        inp.preferences.mapMode === "graph"
      ) {
        targetFps = 0;
        nextState = "idle";
      } else if (inp.drawerOpen) {
        targetFps =
          inp.effectiveTier === "local-ai"
            ? 0
            : Math.min(inp.asciiPreset.ambientFps, 6);
        nextState = targetFps > 0 ? "idle" : "idle";
      } else {
        targetFps = inp.asciiPreset.ambientFps;
        nextState = "animating";
      }

      if (targetFps <= 0) {
        clearPending();
        if (idleZeroTimerRef.current !== null) {
          window.clearTimeout(idleZeroTimerRef.current);
        }
        idleZeroTimerRef.current = window.setTimeout(() => {
          idleZeroTimerRef.current = null;
          if (!stopped && timerRef.current === null && rafRef.current === null) {
            const cells = window.__orbitAsciiMetrics?.activeCells ?? 0;
            publishTelemetry(0, nextState, cells);
          }
        }, 450);
        return;
      }

      if (idleZeroTimerRef.current !== null) {
        window.clearTimeout(idleZeroTimerRef.current);
        idleZeroTimerRef.current = null;
      }

      const intervalMs = 1000 / targetFps;
      const delayMs =
        targetFps >= 58 ? 0 : Math.max(8, Math.round(intervalMs - drawMs));
      if (delayMs === 0) {
        rafRef.current = window.requestAnimationFrame(stepLoop);
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          if (!stopped && !renderInputRef.current.isHiddenOrCovered) {
            rafRef.current = window.requestAnimationFrame(stepLoop);
          }
        }, delayMs);
      }
    };

    requestFrameRef.current = () => {
      if (stopped) return;
      if (renderInputRef.current.isHiddenOrCovered) {
        clearPending();
        publishTelemetry(0, "hidden", 0);
        return;
      }
      clearPending();
      if (idleZeroTimerRef.current !== null) {
        window.clearTimeout(idleZeroTimerRef.current);
        idleZeroTimerRef.current = null;
      }
      lastFrameTimeRef.current = performance.now();
      rafRef.current = window.requestAnimationFrame(stepLoop);
    };

    requestFrameRef.current();

    return () => {
      stopped = true;
      clearPending();
      if (idleZeroTimerRef.current !== null) {
        window.clearTimeout(idleZeroTimerRef.current);
      }
    };
  }, []);

  // Preserve per-mode camera state when switching between Black Hole, Galaxy, and Graph
  useEffect(() => {
    const prev = prevModeRef.current;
    if (prev !== preferences.mapMode) {
      perModeCamRef.current[prev] = { ...camRef.current };
      prevModeRef.current = preferences.mapMode;
      const nextCam =
        perModeCamRef.current[preferences.mapMode] ??
        defaultCamForMode(preferences.mapMode);
      camRef.current = { ...nextCam };
      setZoomPct(Math.round(nextCam.targetZoom * 100));
    }
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [preferences.mapMode]);

  // Wake canvas whenever visual settings, layout, viewport, selection, or visibility change
  useEffect(() => {
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [
    viewport.w,
    viewport.h,
    preferences.asciiDensity,
    preferences.galaxyPreset,
    preferences.glowIntensity,
    preferences.dustDensity,
    preferences.labelDensity,
    preferences.showOrbitalGuides,
    preferences.showUnresolved,
    preferences.showOrphans,
    preferences.performanceProfile,
    effectiveTier,
    effectiveMotionPaused,
    isHiddenOrCovered,
    drawerOpen,
    controlsHidden,
    customizeOpen,
    navigatorVisible,
    inspectorVisible,
    selectedNoteId,
    selectedFolder,
    hoveredNoteId,
    focusedAnchorId,
    focusedFolder,
    currentLayout,
    visibleNotes.length,
    index.totalRealLinks,
  ]);

  // Handle HUD Zoom +/- signals
  useEffect(() => {
    if (
      zoomDeltaSignal.seq === 0 ||
      zoomDeltaSignal.seq === lastZoomSeqRef.current
    ) {
      return;
    }
    lastZoomSeqRef.current = zoomDeltaSignal.seq;
    const factor = zoomDeltaSignal.delta > 0 ? 1.15 : 1 / 1.15;
    camRef.current.targetZoom = Math.max(
      0.7,
      Math.min(1.75, camRef.current.targetZoom * factor)
    );
    setZoomPct(Math.round(camRef.current.targetZoom * 100));
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [zoomDeltaSignal]);

  // Handle Overview / Recenter signal
  useEffect(() => {
    if (
      recenterSignal === 0 ||
      recenterSignal === lastRecenterSeqRef.current
    ) {
      return;
    }
    lastRecenterSeqRef.current = recenterSignal;
    const def = defaultCamForMode(preferences.mapMode);
    camRef.current.targetZoom = def.targetZoom;
    camRef.current.targetTilt = def.targetTilt;
    camRef.current.targetSquash = def.targetSquash;
    camRef.current.targetYaw = def.targetYaw;
    camRef.current.targetPitch = def.targetPitch;
    camRef.current.targetPanX = 0;
    camRef.current.targetPanY = 0;
    setZoomPct(100);
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [preferences.mapMode, recenterSignal]);

  // Handle Camera Angle Presets (Tilted, Edge-on, Overhead, Close)
  useEffect(() => {
    if (
      cameraPresetSignal.seq === 0 ||
      cameraPresetSignal.seq === lastPresetSeqRef.current
    ) {
      return;
    }
    lastPresetSeqRef.current = cameraPresetSignal.seq;
    const cam = camRef.current;
    switch (cameraPresetSignal.preset) {
      case "edge-on":
        cam.targetZoom = 1.05;
        cam.targetTilt = -0.06;
        cam.targetSquash = 0.45;
        cam.targetPitch = 0.08;
        break;
      case "overhead":
        cam.targetZoom = 1.0;
        cam.targetTilt = 0;
        cam.targetSquash = 1.38;
        cam.targetPitch = 1.15;
        break;
      case "close":
        cam.targetZoom = 1.45;
        cam.targetTilt = 0.03;
        cam.targetSquash = 1.0;
        cam.targetPitch = 0.28;
        break;
      case "tilted":
      default:
        cam.targetZoom = 1.0;
        cam.targetTilt = 0;
        cam.targetSquash = 1.0;
        cam.targetPitch = preferences.mapMode === "graph" ? 0.32 : 0;
        break;
    }
    cam.targetPanX = 0;
    cam.targetPanY = 0;
    setZoomPct(Math.round(cam.targetZoom * 100));
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [cameraPresetSignal, preferences.mapMode]);

  // Handle Back History camera pose restore
  useEffect(() => {
    if (
      restorePoseSignal.seq === 0 ||
      restorePoseSignal.seq === lastRestoreSeqRef.current ||
      !restorePoseSignal.pose
    ) {
      return;
    }
    lastRestoreSeqRef.current = restorePoseSignal.seq;
    const [yaw, pitch, zoom] = restorePoseSignal.pose.position;
    const [panX, panY, tilt] = restorePoseSignal.pose.target;
    if (zoom >= 0.5 && zoom <= 3.0) {
      camRef.current.targetYaw = yaw;
      camRef.current.targetPitch = pitch;
      camRef.current.targetZoom = zoom;
      camRef.current.targetPanX = panX;
      camRef.current.targetPanY = panY;
      camRef.current.targetTilt = tilt;
      setZoomPct(Math.round(zoom * 100));
      dirtyRef.current = true;
      requestFrameRef.current();
    }
  }, [restorePoseSignal]);

  // Handle Focus transition
  useEffect(() => {
    if (
      focusTransitionSeq === 0 ||
      focusTransitionSeq === lastFocusSeqRef.current
    ) {
      return;
    }
    lastFocusSeqRef.current = focusTransitionSeq;
    camRef.current.targetZoom = preferences.mapMode === "graph" ? 1.28 : 1.22;
    camRef.current.targetPanX = 0;
    camRef.current.targetPanY = 0;
    setZoomPct(Math.round(camRef.current.targetZoom * 100));
    dirtyRef.current = true;
    requestFrameRef.current();
  }, [focusTransitionSeq, preferences.mapMode]);

  // Direct Canvas hit-test for Graph notes (allows clicking ANY of up to 10,000 real notes)
  const hitTestGraphNote = (clientX: number, clientY: number): string | null => {
    if (preferences.mapMode !== "graph") return null;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let bestId: string | null = null;
    let bestDist = 18;
    for (const [id, pt] of projectedGraphRef.current.entries()) {
      if (!pt.visible) continue;
      const dist = Math.hypot(pt.x - x, pt.y - y);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = id;
      }
    }
    return bestId;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = {
      x: e.clientX,
      y: e.clientY,
      moved: false,
      shift: e.shiftKey,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    if (!drag) {
      if (preferences.mapMode === "graph") {
        const hit = hitTestGraphNote(e.clientX, e.clientY);
        if (hit !== hoveredNoteId) setHoveredNoteId(hit);
      }
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    drag.x = e.clientX;
    drag.y = e.clientY;

    const cam = camRef.current;
    if (drag.shift || e.shiftKey) {
      cam.targetPanX = Math.max(-240, Math.min(240, cam.targetPanX + dx));
      cam.targetPanY = Math.max(-180, Math.min(180, cam.targetPanY + dy));
    } else if (preferences.mapMode === "graph") {
      cam.targetYaw += dx * 0.006;
      cam.targetPitch = Math.max(-1.25, Math.min(1.25, cam.targetPitch + dy * 0.006));
    } else {
      cam.targetTilt = Math.max(-0.55, Math.min(0.55, cam.targetTilt + dx * 0.0022));
      cam.targetSquash = Math.max(0.45, Math.min(1.4, cam.targetSquash + dy * 0.0025));
    }
    dirtyRef.current = true;
    requestFrameRef.current();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingRef.current;
    draggingRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!drag || drag.moved) return;

    const hitId = hitTestGraphNote(e.clientX, e.clientY);
    if (hitId) {
      selectStar(hitId);
      return;
    }
    if (selectedNoteId) selectStar(null);
    else if (selectedFolder) selectFolder(null);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hitId = hitTestGraphNote(e.clientX, e.clientY);
    if (hitId) focusNote(hitId);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const factor = e.deltaY < 0 ? 1.07 : 1 / 1.07;
    camRef.current.targetZoom = Math.max(
      0.7,
      Math.min(1.75, camRef.current.targetZoom * factor)
    );
    setZoomPct(Math.round(camRef.current.targetZoom * 100));
    dirtyRef.current = true;
    requestFrameRef.current();
  };

  const modeCaption =
    preferences.mapMode === "galaxy"
      ? { num: "02 / GALAXY", title: "Spiral Bloom", accent: "#91e7ff" }
      : preferences.mapMode === "graph"
        ? { num: "03 / KNOWLEDGE GRAPH", title: "Constellation", accent: "#c496ff" }
        : { num: "01 / BLACK HOLE", title: "Event Horizon", accent: "#ffbe81" };

  const canvasAriaLabel =
    preferences.mapMode === "galaxy"
      ? "Cyan and violet Spiral Bloom ASCII galaxy map of your notes"
      : preferences.mapMode === "graph"
        ? "Interactive ASCII knowledge graph of your connected notes"
        : "Golden Event Horizon ASCII black hole map of your notes";

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-[#02040a] select-none"
      aria-label={`Interactive ASCII ${preferences.mapMode} universe`}
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={canvasAriaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="block h-full w-full cursor-grab active:cursor-grabbing touch-none"
      />

      {/* Approved V2-inspired quiet editorial title (only when sidebar & drawer are clear) */}
      {!controlsHidden &&
        !covered &&
        preferences.sidebarCollapsed &&
        !drawerOpen &&
        viewport.w >= 768 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-16 left-5 z-10"
          >
            <div
              className="flex items-center gap-2.5 font-mono text-[10.5px] uppercase tracking-[0.14em]"
              style={{ color: modeCaption.accent }}
            >
              <span
                className="inline-block h-px w-6"
                style={{ backgroundColor: modeCaption.accent }}
              />
              <span>{modeCaption.num}</span>
              <span className="text-orbit-muted/80">· {zoomPct}%</span>
            </div>
            <div
              className="mt-1 text-[34px] leading-none tracking-[-0.04em] text-[#f9f8f6] drop-shadow-[0_2px_14px_rgba(0,0,0,0.95)]"
              style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
            >
              {modeCaption.title}
            </div>
          </div>
        )}

      {/* V2-inspired Interactive Floating Note & Folder Markers */}
      <div
        aria-hidden={covered}
        className={`pointer-events-none absolute inset-0 z-10 overflow-hidden ${
          covered ? "hidden" : ""
        }`}
      >
        {markers.map((pin) => (
          <button
            key={pin.key}
            type="button"
            aria-label={pin.ariaLabel}
            aria-pressed={pin.active}
            title={pin.path ?? pin.label}
            onClick={() => {
              if (pin.kind === "folder") {
                selectFolder(pin.id as TopFolder);
              } else if (
                preferences.mapMode === "graph" &&
                pin.id === selectedNoteId
              ) {
                openNoteInDrawer(pin.id, "read");
              } else {
                selectStar(pin.id);
              }
            }}
            onDoubleClick={() => {
              if (pin.kind === "folder") {
                focusFolder(pin.id as TopFolder);
              } else {
                openNoteInDrawer(pin.id, "read");
              }
            }}
            onMouseEnter={() => {
              if (pin.kind === "note") setHoveredNoteId(pin.id);
            }}
            onMouseLeave={() => {
              if (pin.kind === "note" && hoveredNoteId === pin.id) {
                setHoveredNoteId(null);
              }
            }}
            style={{
              left: `${pin.x}px`,
              top: `${pin.y}px`,
              ["--pin-glow" as string]: pin.accent,
            }}
            className={`group pointer-events-auto absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orbit-accent ${
              pin.dimmed ? "opacity-45 hover:opacity-95" : "opacity-100"
            }`}
          >
            {/* Outer subtle ring */}
            <span
              className="absolute inset-1.5 rounded-full border transition-all"
              style={{
                borderColor: pin.active ? pin.accent : "rgba(255,255,255,0.42)",
                boxShadow: pin.active ? `0 0 14px ${pin.accent}` : undefined,
              }}
            />
            {/* Luminous 5px core */}
            <span
              className="h-[5px] w-[5px] rounded-full bg-white"
              style={{
                boxShadow: `0 0 5px #fff, 0 0 10px ${pin.accent}, 0 0 20px ${pin.accent}`,
              }}
            />
            {/* Angled hairline leader + readable label */}
            <span
              className={`pointer-events-none absolute bottom-[30px] flex items-center gap-1.5 whitespace-nowrap text-[12.5px] font-medium tracking-[0.015em] drop-shadow-[0_0_5px_rgba(0,0,0,0.98)] transition-colors ${
                pin.alignRight ? "right-[30px]" : "left-[30px]"
              }`}
              style={{ color: pin.active ? pin.accent : "#f4f6ff" }}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-full h-px w-[22px]"
                style={{
                  backgroundColor: pin.active
                    ? pin.accent
                    : "rgba(255,255,255,0.38)",
                  ...(pin.alignRight
                    ? {
                        left: "100%",
                        transformOrigin: "left",
                        transform: "rotate(43deg)",
                      }
                    : {
                        right: "100%",
                        transformOrigin: "right",
                        transform: "rotate(-43deg)",
                      }),
                }}
              />
              <span className="max-w-[148px] truncate">{pin.label}</span>
              {pin.sublabel && (
                <span className="font-mono text-[10.5px] tabular-nums text-orbit-secondary/90">
                  {pin.sublabel}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
});
