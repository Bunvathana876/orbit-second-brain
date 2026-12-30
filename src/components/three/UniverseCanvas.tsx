"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useOrbit } from "@/context/OrbitContext";
import { BlackHoleCore } from "@/components/three/BlackHoleCore";
import { CosmicDustField } from "@/components/three/CosmicDustField";
import { NoteConstellations } from "@/components/three/NoteConstellations";
import { CameraRig } from "@/components/three/CameraRig";
import {
  ClusterAnchor,
  computeSpatialLayout,
  SpatialLayoutResult,
  Vec3Tuple,
} from "@/lib/spatial/layouts";
import { folderColor } from "@/lib/markdown/parser";
import { IndexedNote, TopFolder, UnresolvedNode } from "@/types/orbit";

function FpsSampler({ onSample }: { onSample: (fps: number) => void }) {
  const framesRef = useRef(0);
  const elapsedRef = useRef(0);

  useFrame((_, delta) => {
    framesRef.current += 1;
    elapsedRef.current += delta;
    if (elapsedRef.current >= 0.75) {
      const measured = Math.round(framesRef.current / elapsedRef.current);
      onSample(Math.min(120, Math.max(1, measured)));
      framesRef.current = 0;
      elapsedRef.current = 0;
    }
  });

  return null;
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

/**
 * Projects 3D cluster headers and priority-sorted note star labels onto a single
 * GPU-composited HTML overlay with 2D bounding-box collision culling.
 * Avoids multi-root React 19 portal races and prevents overlapping labels.
 */
function LabelProjectionSync({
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
  hoveredNoteId,
  labelDensity,
  totalNoteCount,
}: {
  clusters: ClusterAnchor[];
  candidateNotes: {
    note: IndexedNote;
    isSelected: boolean;
    isHovered: boolean;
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
  hoveredNoteId: string | null;
  labelDensity: "minimal" | "smart" | "all";
  totalNoteCount: number;
}) {
  const { camera, size } = useThree();
  const scratchVec = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const halfW = size.width / 2;
    const halfH = size.height / 2;
    const placed: Box2D[] = [];
    const camDist = camera.position.length();

    // 1. Project Constellation Cluster Headers first (always readable in Black Hole & Galaxy)
    for (const cluster of clusters) {
      const el = clusterElsRef.current.get(cluster.folder);
      if (!el) continue;
      if (!showClusters || cluster.count === 0) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      scratchVec.set(
        cluster.position[0],
        cluster.position[1],
        cluster.position[2]
      );
      scratchVec.project(camera);

      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        el.style.visibility = "hidden";
        continue;
      }

      const x = scratchVec.x * halfW + halfW;
      const y = -scratchVec.y * halfH + halfH;
      const box: Box2D = { l: x - 83, t: y - 22, r: x + 83, b: y + 22 };
      if (box.l < 0 || box.r > size.width || box.t < 48 || box.b > size.height - 40 || overlapsAny(box, placed)) {
        el.style.visibility = "hidden";
        continue;
      }
      placed.push(box);

      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      el.style.opacity = "1";
      el.style.visibility = "visible";
    }

    // 2. Project Priority-Sorted Note Labels with 2D Collision Avoidance
    const zoomBudget =
      labelDensity === "minimal"
        ? 6
        : labelDensity === "all" && totalNoteCount <= 40
          ? 32
          : totalNoteCount > 80
            ? camDist < 19
              ? 18
              : 9
            : camDist < 20
              ? 22
              : camDist < 32
                ? 14
                : 8;

    let visibleCount = 0;

    for (const item of candidateNotes) {
      const el = noteElsRef.current.get(item.note.id);
      if (!el) continue;

      const mustShow =
        item.note.id === selectedNoteId || item.note.id === hoveredNoteId;
      if (!mustShow && visibleCount >= zoomBudget) {
        el.style.opacity = "0";
        continue;
      }

      const livePos = currentPosMapRef.current.get(item.note.id);
      const fallback = targetLayout.notePositions[item.note.id] ?? [0, 0, 0];
      scratchVec.set(
        livePos ? livePos.x : fallback[0],
        (livePos ? livePos.y : fallback[1]) + (mustShow ? 0.45 : 0.34),
        livePos ? livePos.z : fallback[2]
      );
      scratchVec.project(camera);

      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        continue;
      }

      const x = scratchVec.x * halfW + halfW;
      const y = -scratchVec.y * halfH + halfH - 6;

      // Keep away from extreme viewport edges where HUD pills sit
      if (x < 40 || x > size.width - 40 || y < 48 || y > size.height - 48) {
        if (!mustShow) {
          el.style.opacity = "0";
          continue;
        }
      }

      const halfLabelW = 96;
      const box: Box2D = {
        l: x - halfLabelW,
        t: y - 22,
        r: x + halfLabelW,
        b: y + 2,
      };

      if (box.l < 0 || box.r > size.width || overlapsAny(box, placed)) {
        el.style.opacity = "0";
        continue;
      }

      placed.push(box);
      visibleCount++;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = "1";
    }

    // 3. Project Unresolved Ghost Labels
    for (const ghost of unresolvedNodes) {
      const el = ghostElsRef.current.get(ghost.id);
      if (!el) continue;
      if (!showUnresolved) {
        el.style.opacity = "0";
        continue;
      }
      const gPos = targetLayout.unresolvedPositions[ghost.id] ?? [0, -5, 0];
      scratchVec.set(gPos[0], gPos[1] + 0.34, gPos[2]);
      scratchVec.project(camera);
      if (scratchVec.z > 1 || scratchVec.z < -1) {
        el.style.opacity = "0";
        continue;
      }
      const x = scratchVec.x * halfW + halfW;
      const y = -scratchVec.y * halfH + halfH - 4;
      const box: Box2D = { l: x - 72, t: y - 23, r: x + 72, b: y + 2 };
      if (overlapsAny(box, placed)) {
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

export function UniverseCanvas({ covered }: { covered: boolean }) {
  const {
    visibleNotes,
    index,
    favorites,
    preferences,
    selectedNoteId,
    hoveredNoteId,
    focusedAnchorId,
    focusedNeighborIds,
    isTabHidden,
    effectiveMotionPaused,
    recenterSignal,
    zoomDeltaSignal,
    setHoveredNoteId,
    selectStar,
    openNoteInDrawer,
    reportFps,
  } = useOrbit();

  const [clusterFocusPos, setClusterFocusPos] = useState<Vec3Tuple | null>(
    null
  );

  const currentPosMapRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const clusterElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const noteElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const ghostElsRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const layoutNotes = useMemo(() => {
    const hidden = new Set(preferences.hiddenFolders);
    return index.spatialNotes.filter(n => !hidden.has(n.folder) && (preferences.showOrphans || !n.isOrphan));
  }, [index.spatialNotes, preferences.hiddenFolders, preferences.showOrphans]);

  const currentLayout = useMemo(
    () =>
      computeSpatialLayout(
        preferences.mapMode,
        preferences.galaxyPreset,
        layoutNotes,
        index.edges,
        index.unresolvedNodes
      ),
    [
      index.edges,
      index.unresolvedNodes,
      preferences.galaxyPreset,
      preferences.mapMode,
      layoutNotes,
    ]
  );

  const activeFocusPosition = useMemo<Vec3Tuple | null>(() => {
    if (focusedAnchorId && currentLayout.notePositions[focusedAnchorId]) {
      return currentLayout.notePositions[focusedAnchorId];
    }
    return clusterFocusPos;
  }, [clusterFocusPos, currentLayout.notePositions, focusedAnchorId]);

  const handleFocusCluster = useCallback((pos: Vec3Tuple) => {
    setClusterFocusPos([pos[0], pos[1] - 1.2, pos[2]]);
  }, []);

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const hasFocusFilter = Boolean(selectedNoteId || focusedAnchorId);

  // Top 36 priority candidate notes mounted as lightweight GPU-positioned labels
  const candidateNotes = useMemo(() => {
    const scored = visibleNotes.map((note) => {
      const isSelected = note.id === selectedNoteId;
      const isHovered = note.id === hoveredNoteId;
      const isNeighbor = hasFocusFilter && focusedNeighborIds.has(note.id);
      const isFav = favSet.has(note.id);

      let priority = note.degree * 2 + (isFav ? 8 : 0);
      if (isNeighbor) priority += 100;
      if (isHovered) priority += 500;
      if (isSelected) priority += 1000;

      return { note, priority, isSelected, isHovered, isNeighbor };
    });

    scored.sort((a, b) => b.priority - a.priority);
    if (hasFocusFilter) {
      return scored
        .filter((s) => s.isSelected || s.isHovered || s.isNeighbor)
        .slice(0, 26);
    }
    return scored.slice(0, 32);
  }, [
    favSet,
    focusedNeighborIds,
    hasFocusFilter,
    hoveredNoteId,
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

  const dprRange: [number, number] = preferences.lowPowerMode
    ? [1, 1]
    : [1, 1.75];

  const showClusters =
    preferences.mapMode === "black-hole" || preferences.mapMode === "galaxy";

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-orbit-void"
      aria-label={`Interactive 3D ${preferences.mapMode} universe`}
    >
      <Canvas
        frameloop={preferences.listViewFallback || isTabHidden || covered ? "never" : "always"}
        dpr={dprRange}
        camera={{ position: [0, 4.2, 29.5], fov: 46, near: 0.1, far: 220 }}
        gl={{
          antialias: !preferences.lowPowerMode,
          powerPreference: preferences.lowPowerMode
            ? "low-power"
            : "high-performance",
          alpha: false,
        }}
        onPointerMissed={() => {
          setClusterFocusPos(null);
          selectStar(null);
        }}
      >
        <color attach="background" args={["#06070C"]} />
        <FpsSampler onSample={reportFps} />

        <CosmicDustField
          mapMode={preferences.mapMode}
          galaxyPreset={preferences.galaxyPreset}
          dustDensity={preferences.dustDensity}
          lowPower={preferences.lowPowerMode}
          paused={effectiveMotionPaused}
        />

        <BlackHoleCore
          visibleWeight={preferences.mapMode === "black-hole" ? 1 : 0}
          paused={effectiveMotionPaused}
          lowPower={preferences.lowPowerMode}
          glowIntensity={preferences.glowIntensity}
        />

        <NoteConstellations
          paused={effectiveMotionPaused}
          notes={visibleNotes}
          edges={index.edges}
          constellationEdges={index.constellationEdges}
          unresolvedNodes={index.unresolvedNodes}
          showUnresolved={preferences.showUnresolved}
          favorites={favorites}
          mapMode={preferences.mapMode}
          galaxyPreset={preferences.galaxyPreset}
          targetLayout={currentLayout}
          currentPosMapRef={currentPosMapRef}
          selectedNoteId={selectedNoteId}
          hoveredNoteId={hoveredNoteId}
          focusedAnchorId={focusedAnchorId}
          focusedNeighborIds={focusedNeighborIds}
          glowIntensity={preferences.glowIntensity}
          lowPower={preferences.lowPowerMode}
          onHoverNote={setHoveredNoteId}
          onSelectNote={(id) => selectStar(id)}
          onOpenNote={(id) => openNoteInDrawer(id, "read")}
        />

        <LabelProjectionSync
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
            preferences.mapMode !== "black-hole" &&
            preferences.showUnresolved &&
            !covered
          }
          selectedNoteId={selectedNoteId}
          hoveredNoteId={hoveredNoteId}
          labelDensity={preferences.labelDensity}
          totalNoteCount={visibleNotes.length}
        />

        <CameraRig
          mapMode={preferences.mapMode}
          autoOrbit={preferences.autoOrbit}
          paused={effectiveMotionPaused}
          lowPower={preferences.lowPowerMode}
          focusPosition={activeFocusPosition}
          recenterSignal={recenterSignal}
          zoomDeltaSignal={zoomDeltaSignal}
        />
      </Canvas>

      {/* Unified GPU-Composited 2D Projected Labels Layer (zero portal races, collision-culled) */}
      <div
        aria-hidden={covered}
        className={`pointer-events-none absolute inset-0 z-10 overflow-hidden ${
          covered ? "hidden" : ""
        }`}
      >
        {/* 6 Constellation Cluster Headers */}
        {currentLayout.clusterAnchors.map((cluster) => (
          <button
            key={`cluster-${cluster.folder}`}
            ref={(el) => {
              if (el) clusterElsRef.current.set(cluster.folder, el);
              else clusterElsRef.current.delete(cluster.folder);
            }}
            type="button"
            style={{ opacity: 0, visibility: "hidden", left: 0, top: 0 }}
            onClick={() => handleFocusCluster(cluster.position)}
            className="group pointer-events-auto absolute flex flex-col items-center whitespace-nowrap rounded-md px-2 py-0.5 text-center select-none will-change-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orbit-accent"
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-orbit-text drop-shadow-[0_2px_8px_rgba(6,7,12,0.95)] group-hover:text-orbit-ivory">
              <span
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{
                  backgroundColor: folderColor(cluster.folder as TopFolder),
                }}
              />
              <span className="max-w-[136px] truncate" title={cluster.folder}>{cluster.folder}</span>
            </span>
            <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-orbit-secondary/85 drop-shadow-[0_1px_6px_rgba(6,7,12,0.95)]">
              {cluster.count} {cluster.count === 1 ? "note" : "notes"}
            </span>
          </button>
        ))}

        {/* Priority-Sorted Collision-Culled Note Star Labels */}
        {candidateNotes.map(({ note, isSelected, isHovered, isNeighbor }) => (
          <div
            key={`nlbl-${note.id}`}
            ref={(el) => {
              if (el) noteElsRef.current.set(note.id, el);
              else noteElsRef.current.delete(note.id);
            }}
            style={{ opacity: 0, left: 0, top: 0 }}
            className={`pointer-events-none absolute max-w-[188px] truncate rounded px-1.5 py-0.5 text-[12px] leading-tight select-none will-change-transform ${
              isSelected
                ? "z-20 bg-orbit-panel/95 font-medium text-orbit-ivory ring-1 ring-orbit-accent/55 shadow-sm"
                : isHovered || isNeighbor
                  ? "z-10 bg-orbit-void/80 font-medium text-orbit-text"
                  : "text-orbit-secondary/90 drop-shadow-[0_1px_6px_rgba(6,7,12,0.98)]"
            }`}
          >
            {note.title}
          </div>
        ))}

        {/* Unresolved Ghost Link Labels */}
        {visibleUnresolved.map((ghost) => (
          <div
            key={`glbl-${ghost.id}`}
            ref={(el) => {
              if (el) ghostElsRef.current.set(ghost.id, el);
              else ghostElsRef.current.delete(ghost.id);
            }}
            style={{ opacity: 0, left: 0, top: 0 }}
            className="pointer-events-none absolute max-w-[142px] truncate rounded border border-dashed border-orbit-resources/45 bg-orbit-void/85 px-1.5 py-0.5 font-mono text-[10px] text-orbit-resources/90 will-change-transform"
          >
            {ghost.title} (missing)
          </div>
        ))}
      </div>
    </div>
  );
}
