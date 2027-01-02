"use client";

import React, { useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useOrbit } from "@/context/OrbitContext";
import { BlackHoleCore } from "@/components/three/BlackHoleCore";
import { CosmicDustField } from "@/components/three/CosmicDustField";
import { NoteConstellations } from "@/components/three/NoteConstellations";
import { CameraRig, DEFAULT_CAMERA_BY_MODE } from "@/components/three/CameraRig";
import {
  createSceneActivityBus,
  RenderScheduler,
  SceneActivityBus,
} from "@/components/three/RenderScheduler";
import {
  ClusterAnchor,
  computeSpatialLayout,
  SpatialLayoutResult,
  Vec3Tuple,
} from "@/lib/spatial/layouts";
import {
  QUALITY_PRESETS,
  resolveDprForMode,
} from "@/lib/spatial/performance";
import { folderColor } from "@/lib/markdown/parser";
import {
  EffectiveQualityTier,
  IndexedNote,
  MapMode,
  TopFolder,
  UnresolvedNode,
} from "@/types/orbit";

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

/** Checks if a 3D point is occluded behind the Black Hole event-horizon shadow cone */
function isOccludedByBlackHole(
  px: number,
  py: number,
  pz: number,
  camPos: THREE.Vector3
): boolean {
  const vx = px - camPos.x;
  const vy = py - camPos.y;
  const vz = pz - camPos.z;
  const vLen = Math.hypot(vx, vy, vz);
  if (vLen < 1e-4) return false;
  const dx = vx / vLen;
  const dy = vy / vLen;
  const dz = vz / vLen;

  // Distance along ray to closest approach to [0, 0, 0]
  const tClosest = -(camPos.x * dx + camPos.y * dy + camPos.z * dz);
  if (tClosest <= 0 || tClosest >= vLen) return false;

  const cx = camPos.x + dx * tClosest;
  const cy = camPos.y + dy * tClosest;
  const cz = camPos.z + dz * tClosest;
  const impactB = Math.hypot(cx, cy, cz);
  return impactB < 2.05; // slightly larger than b_crit = 1.87 so labels never graze the black shadow
}

/**
 * Screen-space label projection with:
 * - Strict priority hierarchy (selected > hovered > direct neighbors > folders > secondary hubs)
 * - Panel safe-zone avoidance (left navigator, right inspector, top strip, bottom controls)
 * - Black Hole event-horizon shadow occlusion & core exclusion zone
 * - Semantic zoom LOD (distant overview emphasizes folders; closer zoom / selection reveals notes)
 */
function LabelProjectionSync({
  mapMode,
  clusters,
  candidateNotes,
  unresolvedNodes,
  targetLayout,
  currentPosMapRef,
  clusterElsRef,
  noteElsRef,
  ghostElsRef,
  showClusters,
  showUnresolved,
  selectedNoteId,
  selectedFolder,
  hoveredNoteId,
  focusedAnchorId,
  focusedFolder,
  labelDensity,
  totalNoteCount,
  safeInsets,
  activityBus,
  projectionRevisionKey,
}: {
  mapMode: MapMode;
  clusters: ClusterAnchor[];
  candidateNotes: {
    note: IndexedNote;
    isSelected: boolean;
    isHovered: boolean;
    isDirect: boolean;
    isNeighbor: boolean;
  }[];
  unresolvedNodes: UnresolvedNode[];
  targetLayout: SpatialLayoutResult;
  currentPosMapRef: React.MutableRefObject<Map<string, THREE.Vector3>>;
  clusterElsRef: React.MutableRefObject<Map<string, HTMLButtonElement>>;
  noteElsRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
  ghostElsRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
  showClusters: boolean;
  showUnresolved: boolean;
  selectedNoteId: string | null;
  selectedFolder: TopFolder | null;
  hoveredNoteId: string | null;
  focusedAnchorId: string | null;
  focusedFolder: TopFolder | null;
  labelDensity: "minimal" | "smart" | "all";
  totalNoteCount: number;
  safeInsets: { left: number; right: number; top: number; bottom: number };
  activityBus: SceneActivityBus;
  projectionRevisionKey: string;
}) {
  const { camera, size } = useThree();
  const scratchVec = useMemo(() => new THREE.Vector3(), []);
  const vpMatrixScratch = useMemo(() => new THREE.Matrix4(), []);
  const lastVpElementsRef = useRef<Float32Array>(new Float32Array(16));
  const lastProjectionKeyRef = useRef("");

  useFrame(() => {
    camera.updateMatrixWorld();
    vpMatrixScratch.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    );
    const curElems = vpMatrixScratch.elements;
    const prevElems = lastVpElementsRef.current;
    let matrixChanged = false;
    for (let i = 0; i < 16; i++) {
      if (Math.abs(curElems[i] - prevElems[i]) > 1e-5) {
        matrixChanged = true;
        break;
      }
    }
    const projKey = `${projectionRevisionKey}:${size.width}x${size.height}`;
    if (
      !matrixChanged &&
      !activityBus.layoutMoving &&
      projKey === lastProjectionKeyRef.current
    ) {
      return;
    }
    for (let i = 0; i < 16; i++) prevElems[i] = curElems[i];
    lastProjectionKeyRef.current = projKey;
    const halfW = size.width / 2;
    const halfH = size.height / 2;
    const placed: Box2D[] = [];
    const camDist = camera.position.length();

    const minX = safeInsets.left;
    const bottomSheet = size.width < 640 && safeInsets.right > 18;
    const maxX = Math.max(minX + 120, size.width - (bottomSheet ? 18 : safeInsets.right));
    const minY = safeInsets.top;
    const maxY = Math.max(minY + 120, size.height * (bottomSheet ? 0.6 : 1) - safeInsets.bottom);

    // Reserve central Black Hole shadow box so labels never cross the black core
    if (mapMode === "black-hole") {
      scratchVec.set(0, 0, 0).project(camera);
      if (scratchVec.z > -1 && scratchVec.z < 1) {
        const bhX = scratchVec.x * halfW + halfW;
        const bhY = -scratchVec.y * halfH + halfH;
        const coreR = (size.height * 2.65 * camera.zoom) / Math.max(camDist, 1);
        placed.push({
          l: bhX - coreR * 1.15,
          t: bhY - coreR * 0.9,
          r: bhX + coreR * 1.15,
          b: bhY + coreR * 0.9,
        });
      }
    }

    const activeFolder = selectedFolder ?? focusedFolder;
    const hasNoteSelection = Boolean(
      selectedNoteId || hoveredNoteId || focusedAnchorId
    );

    // Semantic zoom budget for note labels
    let zoomBudget = 0;
    if (labelDensity === "minimal") {
      zoomBudget = hasNoteSelection ? 6 : 0;
    } else if (labelDensity === "all" && totalNoteCount <= 40) {
      zoomBudget = 28;
    } else if (mapMode === "black-hole") {
      // Black Hole explores folders first; reveal note titles when a folder/note is active or zoomed in
      zoomBudget =
        hasNoteSelection || activeFolder
          ? 12
          : camDist < 16.5
            ? 14
            : camDist < 20
              ? 6
              : 0;
    } else if (mapMode === "galaxy") {
      // Distant view shows folder labels; middle zoom reveals key notes; close zoom resolves titles
      zoomBudget = hasNoteSelection
        ? 14
        : activeFolder
          ? 10
          : camDist < 14
            ? 20
            : camDist < 19.5
              ? 9
              : 0;
    } else {
      // Graph mode: prioritized around focused or key hub ideas
      zoomBudget = hasNoteSelection
        ? 18
        : totalNoteCount > 100
          ? camDist < 18
            ? 16
            : 8
          : 14;
    }

    // STEP 1: Highest priority — Selected, Hovered, Focused, and Direct Neighbors FIRST
    let visibleNotesCount = 0;
    const deferredNotes: typeof candidateNotes = [];

    const projectNoteLabel = (item: (typeof candidateNotes)[number], forcePriority: boolean) => {
      const el = noteElsRef.current.get(item.note.id);
      if (!el) return;

      const selectedGraph = mapMode === "graph" && item.isSelected;
      if (selectedGraph) el.style.visibility = "hidden";
      const mustAttempt =
        item.isSelected ||
        item.isHovered ||
        item.note.id === focusedAnchorId;

      if (!forcePriority && !mustAttempt) {
        if (visibleNotesCount >= zoomBudget) {
          el.style.opacity = "0";
          return;
        }
        if (
          mapMode === "black-hole" &&
          activeFolder &&
          item.note.folder !== activeFolder
        ) {
          el.style.opacity = "0";
          return;
        }
      }

      const livePos = currentPosMapRef.current.get(item.note.id);
      const fallback = targetLayout.notePositions[item.note.id] ?? [0, 0, 0];
      const wx = livePos ? livePos.x : fallback[0];
      const wy = livePos ? livePos.y : fallback[1];
      const wz = livePos ? livePos.z : fallback[2];

      if (
        mapMode === "black-hole" &&
        !mustAttempt &&
        isOccludedByBlackHole(wx, wy, wz, camera.position)
      ) {
        el.style.opacity = "0";
        return;
      }

      scratchVec.set(wx, wy + (mustAttempt ? 0.48 : 0.34), wz);
      scratchVec.project(camera);

      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        return;
      }

      let x = scratchVec.x * halfW + halfW;
      let y = -scratchVec.y * halfH + halfH - 6;

      const halfLabelW = Math.min(
        92,
        Math.max(34, item.note.title.length * 3.7 + 10)
      );
      if (selectedGraph) {
        if (x < 0 || x > size.width || y < 0 || y > size.height) {
          el.style.opacity = "0";
          return;
        }
        x = Math.max(minX + halfLabelW, Math.min(maxX - halfLabelW, x));
        y = Math.max(minY + 22, Math.min(maxY - 2, y));
      }
      const box: Box2D = {
        l: x - halfLabelW,
        t: y - 22,
        r: x + halfLabelW,
        b: y + 2,
      };

      if (box.l < minX || box.r > maxX || box.t < minY || box.b > maxY) {
        if (!item.isHovered) {
          el.style.opacity = "0";
          return;
        }
      }

      if (!item.isHovered && overlapsAny(box, placed)) {
        el.style.opacity = "0";
        return;
      }

      placed.push(box);
      el.style.visibility = "visible";
      visibleNotesCount++;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = "1";
    };

    for (const item of candidateNotes) {
      if (
        item.isSelected ||
        item.isHovered ||
        item.isDirect ||
        item.note.id === focusedAnchorId
      ) {
        projectNoteLabel(item, true);
      } else {
        deferredNotes.push(item);
      }
    }

    // STEP 2: Project Folder / Constellation Headers (in Black Hole & Galaxy)
    for (const cluster of clusters) {
      const el = clusterElsRef.current.get(cluster.folder);
      if (!el) continue;
      if (!showClusters || cluster.count === 0) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      const [cx, cy, cz] = cluster.position;
      if (
        mapMode === "black-hole" &&
        isOccludedByBlackHole(cx, cy, cz, camera.position)
      ) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      scratchVec.set(cx, cy, cz).project(camera);
      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      const x = scratchVec.x * halfW + halfW;
      const labelOffset = mapMode === "black-hole" ? (cy < 0 ? 52 : -54) : -18;
      const y = -scratchVec.y * halfH + halfH + labelOffset;
      const halfWCluster = Math.min(82, Math.max(46, cluster.folder.length * 4.2 + 18));
      const box: Box2D = {
        l: x - halfWCluster,
        t: y - 16,
        r: x + halfWCluster,
        b: y + 16,
      };

      if (
        box.l < minX - 12 ||
        box.r > maxX + 12 ||
        box.t < minY ||
        box.b > maxY ||
        overlapsAny(box, placed)
      ) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      placed.push(box);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = "1";
      el.style.visibility = "visible";
    }

    // STEP 3: Project Secondary / Hub Note Labels within zoom budget
    for (const item of deferredNotes) {
      projectNoteLabel(item, false);
    }

    // STEP 4: Project Unresolved Ghost Labels (in Graph mode)
    for (const ghost of unresolvedNodes) {
      const el = ghostElsRef.current.get(ghost.id);
      if (!el) continue;
      if (!showUnresolved) {
        el.style.opacity = "0";
        continue;
      }
      const gPos = targetLayout.unresolvedPositions[ghost.id] ?? [0, -5, 0];
      scratchVec.set(gPos[0], gPos[1] + 0.34, gPos[2]).project(camera);
      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        continue;
      }
      const x = scratchVec.x * halfW + halfW;
      const y = -scratchVec.y * halfH + halfH - 4;
      const box: Box2D = { l: x - 68, t: y - 20, r: x + 68, b: y + 2 };
      if (
        box.l < minX ||
        box.r > maxX ||
        box.t < minY ||
        box.b > maxY ||
        overlapsAny(box, placed)
      ) {
        el.style.opacity = "0";
        continue;
      }
      placed.push(box);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = "1";
    }
  });

  return null;
}

export const UniverseCanvas = React.memo(function UniverseCanvas({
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
    drawerOpen,
    isTabHidden,
    prefersReducedMotion,
    effectiveMotionPaused,
    liveCameraPoseRef,
    focusTransitionSeq,
    cameraPresetSignal,
    restorePoseSignal,
    recenterSignal,
    zoomDeltaSignal,
    setHoveredNoteId,
    selectStar,
    openNoteInDrawer,
    selectFolder,
    focusNote,
  } = useOrbit();

  const [autoTier, setAutoTier] = useState<EffectiveQualityTier>("balanced");
  const effectiveTier: EffectiveQualityTier =
    preferences.performanceProfile === "auto"
      ? autoTier
      : preferences.performanceProfile;
  const qualityConfig = QUALITY_PRESETS[effectiveTier];
  const isLowResourceTier =
    effectiveTier === "eco" || effectiveTier === "local-ai";
  const effectiveAmbientPaused =
    effectiveMotionPaused || !qualityConfig.ambientAnimation;
  const activityBus = useMemo(() => createSceneActivityBus(), []);

  const currentPosMapRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const clusterElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const noteElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const ghostElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const canvasPointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const initialPosition = useRef(DEFAULT_CAMERA_BY_MODE[preferences.mapMode].position);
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

  // Target position for explicit Focus action (note or folder)
  const focusTargetInfo = useMemo<{
    pos: Vec3Tuple | null;
    dist: number;
  }>(() => {
    if (focusedAnchorId && currentLayout.notePositions[focusedAnchorId]) {
      return {
        pos: currentLayout.notePositions[focusedAnchorId],
        dist: preferences.mapMode !== "graph" ? 8.2 : preferences.neighborDepth === 2 ? 29 : 19,
      };
    }
    if (focusedFolder) {
      const cluster = currentLayout.clusterAnchors.find(
        (c) => c.folder === focusedFolder
      );
      if (cluster) {
        return {
          pos: [
            cluster.position[0],
            cluster.position[1] - (preferences.mapMode === "black-hole" ? 0 : 0.8),
            cluster.position[2],
          ],
          dist: 9.8,
        };
      }
    }
    return { pos: null, dist: 10.2 };
  }, [
    currentLayout.clusterAnchors,
    currentLayout.notePositions,
    focusedAnchorId,
    focusedFolder,
    preferences.mapMode,
    preferences.neighborDepth,
  ]);

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const hasFocusFilter = Boolean(selectedNoteId || focusedAnchorId);

  const candidateNotes = useMemo(() => {
    const scored = visibleNotes.map((note) => {
      const isSelected = note.id === selectedNoteId;
      const isHovered = note.id === hoveredNoteId;
      const isDirect = hasFocusFilter && directNeighborIds.has(note.id);
      const isNeighbor = hasFocusFilter && focusedNeighborIds.has(note.id);
      const isFav = favSet.has(note.id);
      const inActiveFolder =
        Boolean(selectedFolder || focusedFolder) &&
        note.folder === (selectedFolder ?? focusedFolder);

      let priority = note.degree * 2 + (isFav ? 8 : 0);
      if (inActiveFolder) priority += 40;
      if (isNeighbor) priority += 90;
      if (isDirect) priority += 220;
      if (note.id === focusedAnchorId) priority += 900;
      if (isHovered) priority += 1200;
      if (isSelected) priority += 1500;

      return { note, priority, isSelected, isHovered, isDirect, isNeighbor };
    });

    scored.sort((a, b) => Number(b.isSelected) - Number(a.isSelected) || b.priority - a.priority);
    if (hasFocusFilter) {
      return scored
        .filter((s) => s.isSelected || s.isHovered || s.isNeighbor)
        .slice(0, 28);
    }
    return scored.slice(0, 32);
  }, [
    directNeighborIds,
    favSet,
    focusedAnchorId,
    focusedFolder,
    focusedNeighborIds,
    hasFocusFilter,
    hoveredNoteId,
    selectedFolder,
    selectedNoteId,
    visibleNotes,
  ]);

  const visibleNoteIdsSet = useMemo(
    () => new Set(visibleNotes.map((n) => n.id)),
    [visibleNotes]
  );

  const visibleUnresolved = useMemo(() => {
    if (!preferences.showUnresolved || visibleNotes.length > 100) return [];
    return index.unresolvedNodes.filter((u) =>
      u.referencedByIds.some((id) => visibleNoteIdsSet.has(id))
    );
  }, [
    index.unresolvedNodes,
    preferences.showUnresolved,
    visibleNoteIdsSet,
    visibleNotes.length,
  ]);

  const dprRange = resolveDprForMode(qualityConfig, preferences.mapMode);

  const showClusters =
    preferences.mapMode === "black-hole" || preferences.mapMode === "galaxy";

  const inspectorVisible =
    !controlsHidden &&
    !drawerOpen &&
    Boolean(selectedNoteId || selectedFolder);
  const navigatorVisible =
    !controlsHidden && !preferences.sidebarCollapsed && !preferences.focusMode;

  const safeInsets = useMemo(
    () => ({
      left: navigatorVisible ? 242 : 18,
      right: inspectorVisible ? 314 : 18,
      top: controlsHidden ? 18 : 64,
      bottom: controlsHidden ? 18 : 64,
    }),
    [controlsHidden, inspectorVisible, navigatorVisible]
  );

  const isHiddenOrCovered =
    preferences.listViewFallback || isTabHidden || covered;

  const sceneRevisionKey = `${preferences.mapMode}:${preferences.galaxyPreset}:${effectiveTier}:${preferences.glowIntensity}:${preferences.dustDensity}:${preferences.labelDensity}:${preferences.showOrbitalGuides}:${preferences.showUnresolved}:${preferences.showOrphans}:${selectedNoteId ?? ""}:${selectedFolder ?? ""}:${hoveredNoteId ?? ""}:${focusedAnchorId ?? ""}:${focusedFolder ?? ""}:${visibleNotes.length}:${index.totalRealLinks}:${safeInsets.left}:${safeInsets.right}:${safeInsets.top}:${safeInsets.bottom}:${covered ? 1 : 0}`;

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-orbit-void"
      aria-label={`Interactive 3D ${preferences.mapMode} universe`}
      onPointerDown={(e) => {
        canvasPointerDownRef.current = { x: e.clientX, y: e.clientY };
      }}
    >
      <Canvas
        frameloop={isHiddenOrCovered ? "never" : "demand"}
        dpr={dprRange}
        camera={{ position: initialPosition.current, fov: 44, near: 0.1, far: 240 }}
        gl={{
          antialias: qualityConfig.antialias,
          powerPreference: qualityConfig.powerPreference,
          alpha: false,
        }}
        onPointerMissed={(e) => {
          const down = canvasPointerDownRef.current;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) {
            return;
          }
          if (selectedNoteId) {
            selectStar(null);
          } else if (selectedFolder) {
            selectFolder(null);
          }
        }}
      >
        <color attach="background" args={["#03060B"]} />

        <CosmicDustField
          mapMode={preferences.mapMode}
          galaxyPreset={preferences.galaxyPreset}
          dustDensity={preferences.dustDensity}
          realNoteCount={visibleNotes.length}
          lowPower={isLowResourceTier}
          shaderQuality={qualityConfig.shaderQuality}
          skyStarCount={qualityConfig.skyStarCount}
          milkyWayStarCount={qualityConfig.milkyWayStarCount}
          paused={effectiveAmbientPaused}
          activityBus={activityBus}
        />

        {preferences.mapMode === "black-hole" && (
          <BlackHoleCore
            visibleWeight={1}
            paused={effectiveAmbientPaused}
            lowPower={isLowResourceTier}
            shaderQuality={qualityConfig.shaderQuality}
            glowIntensity={preferences.glowIntensity}
            activityBus={activityBus}
          />
        )}

        <NoteConstellations
          paused={effectiveAmbientPaused}
          notes={visibleNotes}
          edges={index.edges}
          unresolvedNodes={index.unresolvedNodes}
          showUnresolved={preferences.showUnresolved}
          showOrbitalGuides={preferences.showOrbitalGuides}
          favorites={favorites}
          mapMode={preferences.mapMode}
          galaxyPreset={preferences.galaxyPreset}
          targetLayout={currentLayout}
          currentPosMapRef={currentPosMapRef}
          selectedNoteId={selectedNoteId}
          selectedFolder={selectedFolder}
          hoveredNoteId={hoveredNoteId}
          focusedAnchorId={focusedAnchorId}
          focusedFolder={focusedFolder}
          directNeighborIds={directNeighborIds}
          focusedNeighborIds={focusedNeighborIds}
          glowIntensity={preferences.glowIntensity}
          lowPower={isLowResourceTier}
          activityBus={activityBus}
          onHoverNote={setHoveredNoteId}
          onSelectNote={(id) => selectStar(id)}
          onFocusOrDoubleClickNote={(id) => focusNote(id)}
        />

        <LabelProjectionSync
          mapMode={preferences.mapMode}
          clusters={currentLayout.clusterAnchors}
          candidateNotes={candidateNotes}
          unresolvedNodes={visibleUnresolved}
          targetLayout={currentLayout}
          currentPosMapRef={currentPosMapRef}
          clusterElsRef={clusterElsRef}
          noteElsRef={noteElsRef}
          ghostElsRef={ghostElsRef}
          showClusters={showClusters && !covered}
          showUnresolved={
            preferences.mapMode === "graph" &&
            preferences.showUnresolved &&
            !covered
          }
          selectedNoteId={selectedNoteId}
          selectedFolder={selectedFolder}
          hoveredNoteId={hoveredNoteId}
          focusedAnchorId={focusedAnchorId}
          focusedFolder={focusedFolder}
          labelDensity={preferences.labelDensity}
          totalNoteCount={visibleNotes.length}
          safeInsets={safeInsets}
          activityBus={activityBus}
          projectionRevisionKey={sceneRevisionKey}
        />

        <CameraRig
          mapMode={preferences.mapMode}
          autoOrbit={preferences.autoOrbit && qualityConfig.allowAutoOrbit}
          paused={effectiveAmbientPaused}
          lowPower={isLowResourceTier}
          inspectorOpen={inspectorVisible}
          navigatorVisible={navigatorVisible}
          focusTargetPosition={focusTargetInfo.pos}
          focusTransitionSeq={focusTransitionSeq}
          focusDistance={focusTargetInfo.dist}
          recenterSignal={recenterSignal}
          zoomDeltaSignal={zoomDeltaSignal}
          cameraPresetSignal={cameraPresetSignal}
          restorePoseSignal={restorePoseSignal}
          liveCameraPoseRef={liveCameraPoseRef}
          activityBus={activityBus}
        />

        <RenderScheduler
          bus={activityBus}
          profile={preferences.performanceProfile}
          effectiveTier={effectiveTier}
          onAutoTierChange={setAutoTier}
          mapMode={preferences.mapMode}
          paused={effectiveMotionPaused}
          prefersReducedMotion={prefersReducedMotion}
          isHiddenOrCovered={isHiddenOrCovered}
          drawerOpen={drawerOpen}
          hasPulsingSelection={Boolean(selectedNoteId || focusedAnchorId)}
          sceneRevisionKey={sceneRevisionKey}
        />
      </Canvas>

      {/* Screen-Space Projected Labels Layer (Sharp, Bloom-Free, Collision & Panel Culled) */}
      <div
        aria-hidden={covered}
        className={`pointer-events-none absolute inset-0 z-10 overflow-hidden ${
          covered ? "hidden" : ""
        }`}
      >
        {/* Folder / Constellation Labels */}
        {currentLayout.clusterAnchors.map((cluster) => {
          const isFolderSelected =
            selectedFolder === cluster.folder ||
            focusedFolder === cluster.folder;
          return (
            <button
              key={`cluster-${cluster.folder}`}
              ref={(el) => {
                if (el) clusterElsRef.current.set(cluster.folder, el);
                else clusterElsRef.current.delete(cluster.folder);
              }}
              type="button"
              style={{ opacity: 0, visibility: "hidden", left: 0, top: 0 }}
              onClick={() => selectFolder(cluster.folder)}
              className={`group pointer-events-auto absolute flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-0.5 text-center select-none will-change-transform transition-colors ${
                isFolderSelected
                  ? "bg-orbit-panel/90 ring-1 ring-orbit-nav/70 text-orbit-ivory shadow-md"
                  : "hover:bg-orbit-panel/60 text-orbit-text"
              }`}
            >
              <span
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: folderColor(cluster.folder as TopFolder),
                }}
              />
              <span
                className="max-w-[128px] truncate text-[12.5px] font-medium tracking-tight drop-shadow-[0_1px_6px_rgba(3,6,11,0.96)]"
                title={cluster.folder}
              >
                {cluster.folder}
              </span>
              <span className="font-mono text-[10.5px] tabular-nums text-orbit-secondary/85 drop-shadow-[0_1px_6px_rgba(3,6,11,0.96)]">
                {cluster.count}
              </span>
            </button>
          );
        })}

        {/* Priority-Sorted Note Star Labels */}
        {candidateNotes.map(({ note, isSelected, isHovered, isDirect }) => (
          <div
            key={`nlbl-${note.id}`}
            ref={(el) => {
              if (el) noteElsRef.current.set(note.id, el);
              else noteElsRef.current.delete(note.id);
            }}
            style={{ opacity: 0, left: 0, top: 0 }}
            className={`pointer-events-none absolute max-w-[186px] truncate rounded-md px-2 py-0.5 text-[12px] leading-tight select-none will-change-transform ${
              isSelected || note.id === focusedAnchorId
                ? "z-20 bg-orbit-panel/95 font-medium text-orbit-ivory ring-1 ring-orbit-accent/70 shadow-[0_4px_14px_rgba(0,0,0,0.65)]"
                : isHovered
                  ? "z-20 bg-orbit-panel/90 font-medium text-orbit-text ring-1 ring-orbit-border"
                  : isDirect
                    ? "z-10 bg-orbit-void/75 font-medium text-orbit-text drop-shadow-[0_1px_6px_rgba(3,6,11,0.98)]"
                    : "text-orbit-secondary drop-shadow-[0_1px_6px_rgba(3,6,11,0.98)]"
            }`}
          >
            {isSelected && preferences.mapMode === "graph" ? (
              <button
                type="button"
                aria-label={`Open graph note ${note.path}`}
                title={note.path}
                className="pointer-events-auto block max-w-full truncate leading-5"
                onClick={() => openNoteInDrawer(note.id, "read")}
              >{note.title}</button>
            ) : note.title}
          </div>
        ))}

        {/* Unresolved Missing Link Labels */}
        {visibleUnresolved.map((ghost) => (
          <div
            key={`glbl-${ghost.id}`}
            ref={(el) => {
              if (el) ghostElsRef.current.set(ghost.id, el);
              else ghostElsRef.current.delete(ghost.id);
            }}
            style={{ opacity: 0, left: 0, top: 0 }}
            className="pointer-events-none absolute max-w-[146px] truncate rounded-md border border-dashed border-orbit-resources/45 bg-orbit-panel/85 px-1.5 py-0.5 font-mono text-[10px] text-orbit-resources/95 will-change-transform"
          >
            {ghost.title}
          </div>
        ))}
      </div>
    </div>
  );
});
