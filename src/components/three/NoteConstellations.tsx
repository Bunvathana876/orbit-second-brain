"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  GalaxyPreset,
  GraphEdge,
  IndexedNote,
  MapMode,
  TopFolder,
  UnresolvedNode,
} from "@/types/orbit";
import { folderColor } from "@/lib/markdown/parser";
import { OrbitalRingSpec, SpatialLayoutResult } from "@/lib/spatial/layouts";
import type { SceneActivityBus } from "@/components/three/RenderScheduler";

interface NoteConstellationsProps {
  notes: IndexedNote[];
  edges: GraphEdge[];
  unresolvedNodes: UnresolvedNode[];
  showUnresolved: boolean;
  showOrbitalGuides: boolean;
  favorites: string[];
  mapMode: MapMode;
  galaxyPreset: GalaxyPreset;
  targetLayout: SpatialLayoutResult;
  currentPosMapRef: React.MutableRefObject<Map<string, THREE.Vector3>>;
  selectedNoteId: string | null;
  selectedFolder: TopFolder | null;
  hoveredNoteId: string | null;
  focusedAnchorId: string | null;
  focusedFolder: TopFolder | null;
  directNeighborIds: Set<string>;
  focusedNeighborIds: Set<string>;
  glowIntensity: number;
  paused: boolean;
  lowPower: boolean;
  activityBus: SceneActivityBus;
  onHoverNote: (id: string | null) => void;
  onSelectNote: (id: string | null) => void;
  onFocusOrDoubleClickNote: (id: string) => void;
}

// Crisp stellar diffraction/corona texture generated procedurally in-memory
function createStarGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0.0, "rgba(255, 255, 255, 1.0)");
  grad.addColorStop(0.14, "rgba(255, 248, 236, 0.94)");
  grad.addColorStop(0.34, "rgba(255, 232, 200, 0.36)");
  grad.addColorStop(0.68, "rgba(180, 205, 245, 0.08)");
  grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Thin, muted 3D orbital guide rings (Solar-System Simulator style).
 * Highlights at most one active folder path at a time in Black Hole / Galaxy,
 * or renders faint dashed inner/outer planetary orbits in Graph mode.
 */
function OrbitalGuidesLayer({
  rings,
  activeFolder,
  visible,
}: {
  rings: OrbitalRingSpec[];
  activeFolder: TopFolder | null;
  visible: boolean;
}) {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    if (!visible || rings.length === 0) return geo;

    const segments = 192;
    const positions: number[] = [];
    const colors: number[] = [];
    const colorTmp = new THREE.Color();
    const mutedSlate = new THREE.Color("#2D435E");
    const innerOrbitTint = new THREE.Color("#58A6FF");
    const outerOrbitTint = new THREE.Color("#334B68");
    const warmHighlight = new THREE.Color("#FFC579");

    for (const ring of rings) {
      const isHighlighted = Boolean(
        ring.folder && activeFolder && ring.folder === activeFolder
      );

      let alphaWeight = 0.22;
      if (ring.tier === "folder-orbit") {
        if (isHighlighted) {
          colorTmp
            .set(folderColor(ring.folder!))
            .lerp(warmHighlight, 0.45);
          alphaWeight = 0.68;
        } else {
          colorTmp.copy(mutedSlate);
          alphaWeight = activeFolder ? 0.1 : 0.38;
        }
      } else if (ring.tier === "sector-arc") {
        if (isHighlighted) {
          colorTmp.set(folderColor(ring.folder ?? "Projects")).lerp(warmHighlight, 0.4);
          alphaWeight = 0.46;
        } else {
          colorTmp.copy(mutedSlate);
          alphaWeight = 0.11;
        }
      } else if (ring.tier === "inner-direct") {
        colorTmp.copy(innerOrbitTint).lerp(warmHighlight, 0.25);
        alphaWeight = 0.36;
      } else {
        colorTmp.copy(outerOrbitTint);
        alphaWeight = 0.2;
      }

      colorTmp.multiplyScalar(alphaWeight);

      const stepStride = ring.dashed ? 2 : 1;
      for (let s = 0; s < segments; s += stepStride) {
        const a0 = (s / segments) * Math.PI * 2;
        const a1 = ((s + 1) / segments) * Math.PI * 2;

        const c0 = Math.cos(a0) * ring.radiusX;
        const s0 = Math.sin(a0) * ring.radiusZ;
        const c1 = Math.cos(a1) * ring.radiusX;
        const s1 = Math.sin(a1) * ring.radiusZ;

        const x0 =
          ring.center[0] + ring.basisU[0] * c0 + ring.basisV[0] * s0;
        const y0 =
          ring.center[1] + ring.basisU[1] * c0 + ring.basisV[1] * s0;
        const z0 =
          ring.center[2] + ring.basisU[2] * c0 + ring.basisV[2] * s0;

        const x1 =
          ring.center[0] + ring.basisU[0] * c1 + ring.basisV[0] * s1;
        const y1 =
          ring.center[1] + ring.basisU[1] * c1 + ring.basisV[1] * s1;
        const z1 =
          ring.center[2] + ring.basisU[2] * c1 + ring.basisV[2] * s1;

        positions.push(x0, y0, z0, x1, y1, z1);
        colors.push(
          colorTmp.r,
          colorTmp.g,
          colorTmp.b,
          colorTmp.r,
          colorTmp.g,
          colorTmp.b
        );
      }
    }

    geo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }, [activeFolder, rings, visible]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  if (!visible || rings.length === 0) return null;

  return (
    <lineSegments geometry={geometry} raycast={() => null} renderOrder={1}>
      <lineBasicMaterial
        vertexColors
        transparent
        opacity={0.95}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </lineSegments>
  );
}

export function NoteConstellations({
  notes,
  edges,
  unresolvedNodes,
  showUnresolved,
  showOrbitalGuides,
  favorites,
  mapMode,
  galaxyPreset,
  targetLayout,
  currentPosMapRef,
  selectedNoteId,
  selectedFolder,
  hoveredNoteId,
  focusedAnchorId,
  focusedFolder,
  directNeighborIds,
  focusedNeighborIds,
  glowIntensity,
  paused,
  lowPower,
  activityBus,
  onHoverNote,
  onSelectNote,
  onFocusOrDoubleClickNote,
}: NoteConstellationsProps) {
  const { camera, gl } = useThree();
  const coreMeshRef = useRef<THREE.InstancedMesh>(null);
  const haloMeshRef = useRef<THREE.InstancedMesh>(null);
  const hitMeshRef = useRef<THREE.InstancedMesh>(null);
  const ringMeshRef = useRef<THREE.InstancedMesh>(null);
  const ghostMeshRef = useRef<THREE.InstancedMesh>(null);

  const visualDirtyRef = useRef(true);
  const positionsSettledRef = useRef(false);
  const pulseClockRef = useRef(0);
  const lastCamQuatRef = useRef(new THREE.Quaternion(NaN, NaN, NaN, NaN));
  const lastHaloQuatRef = useRef(new THREE.Quaternion(NaN, NaN, NaN, NaN));
  const lastCamPosRef = useRef(new THREE.Vector3(NaN, NaN, NaN));
  const baseScaleCacheRef = useRef<Float32Array>(new Float32Array(0));
  const ringNoteIndicesRef = useRef<number[]>([]);

  // Track pointer movement so a drag orbit NEVER triggers a star click or opens a note
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const wasDraggedRef = useRef(false);

  useEffect(() => {
    const dom = gl.domElement;
    const onDown = (ev: PointerEvent) => {
      pointerDownPosRef.current = { x: ev.clientX, y: ev.clientY };
      wasDraggedRef.current = false;
    };
    const onMove = (ev: PointerEvent) => {
      const start = pointerDownPosRef.current;
      if (!start) return;
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 5) {
        wasDraggedRef.current = true;
      }
    };
    const onUp = () => {
      pointerDownPosRef.current = null;
    };
    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [gl]);

  const glowTexture = useMemo(() => createStarGlowTexture(), []);
  const favSet = useMemo(() => new Set(favorites), [favorites]);

  useEffect(() => {
    const map = currentPosMapRef.current;
    for (const id of map.keys()) {
      if (!targetLayout.notePositions[id]) map.delete(id);
    }
    for (const note of notes) {
      const target = targetLayout.notePositions[note.id] ?? [0, 0, 0];
      if (!map.has(note.id)) {
        map.set(note.id, new THREE.Vector3(target[0], target[1], target[2]));
      }
    }
  }, [currentPosMapRef, notes, targetLayout.notePositions]);

  const starColors = useMemo(
    () =>
      new Map(notes.map((n) => [n.id, new THREE.Color(folderColor(n.folder))])),
    [notes]
  );

  const notesById = useMemo(
    () => new Map(notes.map((n) => [n.id, n])),
    [notes]
  );

  // Build directional link lookup (source -> target) for showing direction chevrons on selection/hover
  const directedLinkSet = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      for (const out of n.outgoingLinks) {
        if (out.targetId && starColors.has(out.targetId)) {
          set.add(`${n.id}=>${out.targetId}`);
        }
      }
    }
    return set;
  }, [notes, starColors]);

  // ONLY real Markdown WikiLink relationships receive connection lines (zero fake constellation triangles!)
  const activeEdges = useMemo(() => {
    const realVisible = edges.filter(
      (e) =>
        e.kind === "wikilink" &&
        starColors.has(e.sourceId) &&
        starColors.has(e.targetId)
    );

    if (mapMode === "graph") {
      if (focusedAnchorId) {
        return realVisible.filter(
          (e) => focusedNeighborIds.has(e.sourceId) && focusedNeighborIds.has(e.targetId)
        );
      }
      return realVisible;
    }

    // In Black Hole & Galaxy: reveal real links cleanly around selection, focus, or hover
    const activeAnchor = hoveredNoteId ?? selectedNoteId ?? focusedAnchorId;
    if (!activeAnchor) return [];
    return realVisible.filter(
      (e) => e.sourceId === activeAnchor || e.targetId === activeAnchor
    );
  }, [
    edges,
    focusedNeighborIds,
    focusedAnchorId,
    hoveredNoteId,
    mapMode,
    selectedNoteId,
    starColors,
  ]);

  const activeFolderHighlight = useMemo<TopFolder | null>(() => {
    if (selectedFolder) return selectedFolder;
    if (focusedFolder) return focusedFolder;
    const activeNoteId = hoveredNoteId ?? selectedNoteId ?? focusedAnchorId;
    if (activeNoteId) return notesById.get(activeNoteId)?.folder ?? null;
    return null;
  }, [
    focusedAnchorId,
    focusedFolder,
    hoveredNoteId,
    notesById,
    selectedFolder,
    selectedNoteId,
  ]);

  const hasNoteFocus = Boolean(selectedNoteId || focusedAnchorId);
  const hasFolderFocus = Boolean(
    !hasNoteFocus && (selectedFolder || focusedFolder)
  );

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorScratch = useMemo(() => new THREE.Color(), []);
  const whiteColor = useMemo(() => new THREE.Color("#FFF6E5"), []);
  const warmAccentColor = useMemo(() => new THREE.Color("#FFC579"), []);
  const navBlueColor = useMemo(() => new THREE.Color("#79B8FF"), []);
  const mutedColor = useMemo(() => new THREE.Color("#182436"), []);
  const dirVecScratch = useMemo(() => new THREE.Vector3(), []);
  const perpScratch = useMemo(() => new THREE.Vector3(), []);
  const camVecScratch = useMemo(() => new THREE.Vector3(), []);

  // Allocate batched line buffer with space for edges + directional chevron ticks on incident edges
  const maxSegments = Math.max(1, activeEdges.length + 64);
  const lineBuffers = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(maxSegments * 6), 3)
    );
    geo.setAttribute(
      "color",
      new THREE.BufferAttribute(new Float32Array(maxSegments * 6), 3)
    );
    geo.setDrawRange(0, 0);
    return geo;
  }, [maxSegments]);

  const reticleGeo = useMemo(() => new THREE.RingGeometry(0.91, 1.0, 48), []);
  const coreGeo = useMemo(
    () => new THREE.SphereGeometry(1, notes.length > 1000 ? 8 : 16, notes.length > 1000 ? 6 : 16),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [notes.length > 1000]
  );
  const haloGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const hitGeo = useMemo(() => new THREE.SphereGeometry(1, 8, 8), []);
  const ghostOctaGeo = useMemo(() => new THREE.OctahedronGeometry(0.13, 0), []);

  useEffect(() => () => lineBuffers.dispose(), [lineBuffers]);
  useEffect(() => () => reticleGeo.dispose(), [reticleGeo]);
  useEffect(() => () => coreGeo.dispose(), [coreGeo]);
  useEffect(() => () => haloGeo.dispose(), [haloGeo]);
  useEffect(() => () => hitGeo.dispose(), [hitGeo]);
  useEffect(() => () => ghostOctaGeo.dispose(), [ghostOctaGeo]);
  useEffect(
    () => () => {
      glowTexture?.dispose();
      document.body.style.cursor = "";
    },
    [glowTexture]
  );

  // Mark visuals dirty only when layout, edges, selection, or appearance actually change
  // (avoids unnecessary star matrix re-uploads & WebGL wakeups on prose-only autosaves).
  const starSignature = useMemo(
    () => `${notes.length}:${targetLayout === undefined ? 0 : 1}`,
    [notes.length, targetLayout]
  );
  useEffect(() => {
    visualDirtyRef.current = true;
    positionsSettledRef.current = false;
    activityBus.requestFrames(2, false);
  }, [
    activityBus,
    starSignature,
    activeEdges,
    targetLayout,
    selectedNoteId,
    selectedFolder,
    hoveredNoteId,
    focusedAnchorId,
    focusedFolder,
    directNeighborIds,
    focusedNeighborIds,
    favorites,
    mapMode,
    galaxyPreset,
    glowIntensity,
    lowPower,
  ]);

  const visibleUnresolved = useMemo(() => {
    if (!showUnresolved || notes.length > 100) return [];
    return unresolvedNodes.filter((u) =>
      u.referencedByIds.some((id) => starColors.has(id))
    );
  }, [notes.length, showUnresolved, unresolvedNodes, starColors]);

  // Batched unresolved ghost connector lines (1 draw call + 1 geometry for all ghosts)
  const ghostLinesGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    if (mapMode !== "graph" || visibleUnresolved.length === 0) return geo;
    const pts = new Float32Array(visibleUnresolved.length * 6);
    for (let i = 0; i < visibleUnresolved.length; i++) {
      const ghost = visibleUnresolved[i];
      const gPos = targetLayout.unresolvedPositions[ghost.id] ?? [0, -5, 0];
      const refPos = targetLayout.notePositions[ghost.referencedByIds[0]] ?? gPos;
      const b = i * 6;
      pts[b] = refPos[0];
      pts[b + 1] = refPos[1];
      pts[b + 2] = refPos[2];
      pts[b + 3] = gPos[0];
      pts[b + 4] = gPos[1];
      pts[b + 5] = gPos[2];
    }
    geo.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    return geo;
  }, [mapMode, targetLayout.notePositions, targetLayout.unresolvedPositions, visibleUnresolved]);

  useEffect(() => () => ghostLinesGeo.dispose(), [ghostLinesGeo]);

  // Update batched ghost octahedron instanced mesh only when unresolved list or layout changes
  useEffect(() => {
    const mesh = ghostMeshRef.current;
    if (!mesh || mapMode !== "graph") return;
    const n = visibleUnresolved.length;
    mesh.count = n;
    for (let i = 0; i < n; i++) {
      const gPos = targetLayout.unresolvedPositions[visibleUnresolved[i].id] ?? [0, -5, 0];
      dummy.position.set(gPos[0], gPos[1], gPos[2]);
      dummy.quaternion.identity();
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    if (n > 0) mesh.instanceMatrix.needsUpdate = true;
  }, [dummy, mapMode, targetLayout.unresolvedPositions, visibleUnresolved]);

  useFrame((_, delta) => {
    const count = notes.length;
    const coreMesh = coreMeshRef.current;
    const haloMesh = haloMeshRef.current;
    const hitMesh = hitMeshRef.current;
    const ringMesh = ringMeshRef.current;
    if (!coreMesh || !hitMesh) return;

    const safeDelta = Math.min(delta, 0.12);
    if (!paused) {
      pulseClockRef.current += safeDelta;
    }

    const posMap = currentPosMapRef.current;
    const pulseTime = pulseClockRef.current;
    const activeInspectId = hoveredNoteId ?? selectedNoteId ?? focusedAnchorId;

    const camQuatChanged =
      Math.abs(camera.quaternion.x - lastCamQuatRef.current.x) > 1e-5 ||
      Math.abs(camera.quaternion.y - lastCamQuatRef.current.y) > 1e-5 ||
      Math.abs(camera.quaternion.z - lastCamQuatRef.current.z) > 1e-5 ||
      Math.abs(camera.quaternion.w - lastCamQuatRef.current.w) > 1e-5;
    const camPosChanged =
      camera.position.distanceToSquared(lastCamPosRef.current) > 1e-5;
    const hasPulse = Boolean((selectedNoteId || focusedAnchorId) && !lowPower && !paused);

    // Step 1: Damp note positions only while layout is still settling
    let anyMoved = false;
    if (!positionsSettledRef.current) {
      for (let i = 0; i < count; i++) {
        const note = notes[i];
        const target = targetLayout.notePositions[note.id] ?? [0, 0, 0];
        let cur = posMap.get(note.id);
        if (!cur) {
          cur = new THREE.Vector3(target[0], target[1], target[2]);
          posMap.set(note.id, cur);
          anyMoved = true;
        } else {
          const dx = target[0] - cur.x;
          const dy = target[1] - cur.y;
          const dz = target[2] - cur.z;
          if (dx * dx + dy * dy + dz * dz > 1e-6) {
            cur.x = THREE.MathUtils.damp(cur.x, target[0], 6.5, safeDelta);
            cur.y = THREE.MathUtils.damp(cur.y, target[1], 6.5, safeDelta);
            cur.z = THREE.MathUtils.damp(cur.z, target[2], 6.5, safeDelta);
            anyMoved = true;
          } else {
            cur.set(target[0], target[1], target[2]);
          }
        }
      }
      if (!anyMoved) {
        positionsSettledRef.current = true;
      }
    }
    activityBus.notifyLayoutMoving(anyMoved);

    const needsFullUpdate = anyMoved || visualDirtyRef.current;

    // Fast path 1: Completely settled and nothing changed -> 0 matrix updates, 0 GPU uploads!
    if (!needsFullUpdate && !camQuatChanged && !camPosChanged && !hasPulse) {
      return;
    }

    // Fast path 2: Settled & camera stationary, ONLY pulsing 1-2 selected/focused stars
    if (!needsFullUpdate && !camQuatChanged && !camPosChanged && hasPulse) {
      const pulse = 1 + 0.07 * Math.sin(pulseTime * 2.8);
      for (let i = 0; i < count; i++) {
        const note = notes[i];
        if (note.id !== selectedNoteId && note.id !== focusedAnchorId) continue;
        const cur = posMap.get(note.id);
        if (!cur) continue;
        const baseScale = baseScaleCacheRef.current[i] || 0.08;
        dummy.position.copy(cur);
        dummy.quaternion.identity();
        dummy.scale.setScalar(baseScale * 1.9 * pulse);
        dummy.updateMatrix();
        coreMesh.setMatrixAt(i, dummy.matrix);
        coreMesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }

    // Fast path 3: Settled & visuals unchanged, ONLY camera rotated -> refresh billboards only when angle shifts
    if (!needsFullUpdate && (camQuatChanged || camPosChanged)) {
      lastCamQuatRef.current.copy(camera.quaternion);
      lastCamPosRef.current.copy(camera.position);

      const haloAngleThreshold = count > 1000 ? 0.035 : 0.002;
      const haloNeedsOrient =
        Number.isNaN(lastHaloQuatRef.current.x) ||
        camera.quaternion.angleTo(lastHaloQuatRef.current) > haloAngleThreshold;

      if (
        haloMesh &&
        haloNeedsOrient &&
        !(lowPower && !selectedNoteId && !focusedAnchorId && !hoveredNoteId)
      ) {
        lastHaloQuatRef.current.copy(camera.quaternion);
        const scales = baseScaleCacheRef.current;
        for (let i = 0; i < count; i++) {
          const note = notes[i];
          const cur = posMap.get(note.id);
          if (!cur) continue;
          const haloScale = scales[count + i];
          if (haloScale <= 0.002) continue;
          dummy.position.copy(cur);
          dummy.quaternion.copy(camera.quaternion);
          dummy.scale.setScalar(haloScale);
          dummy.updateMatrix();
          haloMesh.setMatrixAt(i, dummy.matrix);
        }
        haloMesh.instanceMatrix.needsUpdate = true;
      }

      if (ringMesh && ringNoteIndicesRef.current.length > 0) {
        const ringIndices = ringNoteIndicesRef.current;
        const scales = baseScaleCacheRef.current;
        for (let r = 0; r < ringIndices.length; r++) {
          const i = ringIndices[r];
          const note = notes[i];
          const cur = posMap.get(note.id);
          if (!cur) continue;
          dummy.position.copy(cur);
          dummy.quaternion.copy(camera.quaternion);
          dummy.scale.setScalar(scales[count * 2 + i] || 0.3);
          dummy.updateMatrix();
          ringMesh.setMatrixAt(r, dummy.matrix);
        }
        ringMesh.instanceMatrix.needsUpdate = true;
      }

      if (hasPulse) {
        const pulse = 1 + 0.07 * Math.sin(pulseTime * 2.8);
        for (let i = 0; i < count; i++) {
          const note = notes[i];
          if (note.id !== selectedNoteId && note.id !== focusedAnchorId) continue;
          const cur = posMap.get(note.id);
          if (!cur) continue;
          const baseScale = baseScaleCacheRef.current[i] || 0.08;
          dummy.position.copy(cur);
          dummy.quaternion.identity();
          dummy.scale.setScalar(baseScale * 1.9 * pulse);
          dummy.updateMatrix();
          coreMesh.setMatrixAt(i, dummy.matrix);
          coreMesh.instanceMatrix.needsUpdate = true;
        }
      }
      return;
    }

    // Full update path (runs only during transitions or when notes/selection/appearance changed)
    visualDirtyRef.current = false;
    lastCamQuatRef.current.copy(camera.quaternion);
    lastHaloQuatRef.current.copy(camera.quaternion);
    lastCamPosRef.current.copy(camera.position);

    if (baseScaleCacheRef.current.length < count * 3) {
      baseScaleCacheRef.current = new Float32Array(Math.max(1, count * 3));
    }
    const scaleCache = baseScaleCacheRef.current;
    ringNoteIndicesRef.current.length = 0;

    coreMesh.count = hitMesh.count = count;
    if (haloMesh) haloMesh.count = count;

    let ringInstanceCount = 0;

    for (let i = 0; i < count; i++) {
      const note = notes[i];
      const target = targetLayout.notePositions[note.id] ?? [0, 0, 0];
      let cur = posMap.get(note.id);
      if (!cur) {
        cur = new THREE.Vector3(target[0], target[1], target[2]);
        posMap.set(note.id, cur);
      }

      const isSelected = note.id === selectedNoteId;
      const isFocusedCenter = note.id === focusedAnchorId;
      const isHovered = note.id === hoveredNoteId;
      const isDirect = hasNoteFocus && directNeighborIds.has(note.id);
      const isSecond =
        hasNoteFocus && !isSelected && !isFocusedCenter && !isDirect && focusedNeighborIds.has(note.id);
      const isInSelectedFolder =
        hasFolderFocus && note.folder === (selectedFolder ?? focusedFolder);
      const isFav = favSet.has(note.id);

      // Subtle, crisp stellar core size hierarchy (selected > direct > indirect > dimmed)
      const baseScale =
        (mapMode === "galaxy" ? 0.064 : 0.074) +
        Math.min(0.055, note.degree * 0.009) +
        (isFav ? 0.012 : 0);
      scaleCache[i] = baseScale;

      const pulse =
        (isSelected || isFocusedCenter) && !lowPower && !paused
          ? 1 + 0.07 * Math.sin(pulseTime * 2.8)
          : 1;

      let highlightMul = 1.0;
      if (isFocusedCenter || isSelected) highlightMul = 1.9;
      else if (isHovered) highlightMul = 1.55;
      else if (isDirect) highlightMul = 1.32;
      else if (isSecond) highlightMul = 0.95;
      else if (hasNoteFocus) highlightMul = 0.48;
      else if (hasFolderFocus) highlightMul = isInSelectedFolder ? 1.35 : 0.55;

      // 1. Crisp Star Core
      dummy.position.copy(cur);
      dummy.quaternion.identity();
      dummy.scale.setScalar(baseScale * highlightMul * pulse);
      dummy.updateMatrix();
      coreMesh.setMatrixAt(i, dummy.matrix);

      colorScratch.copy(starColors.get(note.id)!);
      if (isSelected || isFocusedCenter) {
        colorScratch.lerp(warmAccentColor, 0.45).lerp(whiteColor, 0.45);
      } else if (isHovered || isDirect || isInSelectedFolder) {
        colorScratch.lerp(whiteColor, 0.42);
      } else if (hasNoteFocus && !isSecond) {
        colorScratch.lerp(mutedColor, 0.82);
      } else if (hasFolderFocus && !isInSelectedFolder) {
        colorScratch.lerp(mutedColor, 0.7);
      } else {
        colorScratch.lerp(whiteColor, 0.25);
      }
      coreMesh.setColorAt(i, colorScratch);

      // 2. Soft Camera-Facing Star Corona
      if (haloMesh) {
        dummy.position.copy(cur);
        dummy.quaternion.copy(camera.quaternion);
        const haloScale =
          lowPower || galaxyPreset === "minimal"
            ? isSelected || isFocusedCenter || isHovered
              ? baseScale * 7.0
              : 0.001
            : baseScale *
              (isFocusedCenter || isSelected
                ? 15.0
                : isHovered
                  ? 11.5
                  : isDirect || isInSelectedFolder
                    ? 8.8
                    : hasNoteFocus && !isSecond
                      ? 1.8
                      : 6.8) *
              glowIntensity;
        scaleCache[count + i] = haloScale;
        dummy.scale.setScalar(haloScale);
        dummy.updateMatrix();
        haloMesh.setMatrixAt(i, dummy.matrix);

        colorScratch.copy(starColors.get(note.id)!);
        if (isFocusedCenter || isSelected) {
          colorScratch.lerp(warmAccentColor, 0.5);
        } else if ((hasNoteFocus && !isDirect && !isSecond) || (hasFolderFocus && !isInSelectedFolder)) {
          colorScratch.multiplyScalar(0.12);
        }
        haloMesh.setColorAt(i, colorScratch);
      }

      // 3. Solar-System Selection & Direct-Neighbor Outline Reticle Rings (up to 64 active rings)
      if (
        ringMesh &&
        ringInstanceCount < 64 &&
        (isSelected || isFocusedCenter || isHovered || isDirect)
      ) {
        dummy.position.copy(cur);
        dummy.quaternion.copy(camera.quaternion);
        const ringRadius =
          isSelected || isFocusedCenter
            ? Math.max(0.36, baseScale * 4.4)
            : isHovered
              ? Math.max(0.28, baseScale * 3.5)
              : Math.max(0.23, baseScale * 2.85);
        scaleCache[count * 2 + i] = ringRadius;
        ringNoteIndicesRef.current.push(i);
        dummy.scale.setScalar(ringRadius);
        dummy.updateMatrix();
        ringMesh.setMatrixAt(ringInstanceCount, dummy.matrix);

        if (isSelected || isFocusedCenter) {
          colorScratch.copy(warmAccentColor);
        } else if (isHovered) {
          colorScratch.copy(whiteColor);
        } else {
          colorScratch.copy(navBlueColor).lerp(starColors.get(note.id)!, 0.35);
        }
        ringMesh.setColorAt(ringInstanceCount, colorScratch);
        ringInstanceCount++;
      }

      // 4. Invisible Generous Raycast Hit Sphere
      dummy.position.copy(cur);
      dummy.quaternion.identity();
      dummy.scale.setScalar(count > 400 ? 0.34 : 0.6);
      dummy.updateMatrix();
      hitMesh.setMatrixAt(i, dummy.matrix);
    }

    coreMesh.instanceMatrix.needsUpdate = true;
    if (coreMesh.instanceColor) coreMesh.instanceColor.needsUpdate = true;

    if (haloMesh) {
      haloMesh.instanceMatrix.needsUpdate = true;
      if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
    }

    if (ringMesh) {
      ringMesh.count = ringInstanceCount;
      ringMesh.instanceMatrix.needsUpdate = true;
      if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
    }

    hitMesh.instanceMatrix.needsUpdate = true;

    // Update Real Relationship Lines + Directional Arrow Chevrons on Active Selection/Hover
    const geo = lineBuffers;
    const posArr = geo.attributes.position.array as Float32Array;
    const colArr = geo.attributes.color.array as Float32Array;
    let segIdx = 0;

    for (let eIdx = 0; eIdx < activeEdges.length; eIdx++) {
      if (segIdx >= maxSegments) break;
      const edge = activeEdges[eIdx];
      const pA = posMap.get(edge.sourceId);
      const pB = posMap.get(edge.targetId);
      if (!pA || !pB) continue;

      const touchesInspect =
        activeInspectId &&
        (edge.sourceId === activeInspectId || edge.targetId === activeInspectId);
      const bothInFocus =
        hasNoteFocus &&
        focusedNeighborIds.has(edge.sourceId) &&
        focusedNeighborIds.has(edge.targetId);

      let brightness = mapMode === "graph" ? 0.22 : 0.55;
      if (hasNoteFocus || hoveredNoteId) {
        if (touchesInspect) brightness = 0.88;
        else if (bothInFocus) brightness = 0.28;
        else brightness = 0.035;
      }

      const colA = starColors.get(edge.sourceId)!;
      const colB = starColors.get(edge.targetId)!;

      const base = segIdx * 6;
      posArr[base] = pA.x;
      posArr[base + 1] = pA.y;
      posArr[base + 2] = pA.z;
      posArr[base + 3] = pB.x;
      posArr[base + 4] = pB.y;
      posArr[base + 5] = pB.z;

      colorScratch.copy(colA);
      if (touchesInspect) colorScratch.lerp(warmAccentColor, 0.42);
      colorScratch.multiplyScalar(brightness);
      colArr[base] = colorScratch.r;
      colArr[base + 1] = colorScratch.g;
      colArr[base + 2] = colorScratch.b;

      colorScratch.copy(colB);
      if (touchesInspect) colorScratch.lerp(warmAccentColor, 0.42);
      colorScratch.multiplyScalar(brightness);
      colArr[base + 3] = colorScratch.r;
      colArr[base + 4] = colorScratch.g;
      colArr[base + 5] = colorScratch.b;
      segIdx++;

      // Add subtle directional chevron ticks on hovered/selected/focused links
      if (touchesInspect && segIdx + 4 + (activeEdges.length - eIdx - 1) <= maxSegments) {
        const appendChevron = (from: THREE.Vector3, to: THREE.Vector3) => {
          dirVecScratch.subVectors(to, from);
          const len = dirVecScratch.length();
          if (len < 0.8) return;
          dirVecScratch.divideScalar(len);

          // Tip sits 66% from source toward target
          const tipX = from.x + (to.x - from.x) * 0.66;
          const tipY = from.y + (to.y - from.y) * 0.66;
          const tipZ = from.z + (to.z - from.z) * 0.66;

          camVecScratch.subVectors(camera.position, to).normalize();
          perpScratch.crossVectors(dirVecScratch, camVecScratch).normalize();

          const wingBack = Math.min(0.32, len * 0.08);
          const wingSpread = wingBack * 0.52;

          for (const sign of [-1, 1]) {
            if (segIdx >= maxSegments) break;
            const b = segIdx * 6;
            posArr[b] = tipX;
            posArr[b + 1] = tipY;
            posArr[b + 2] = tipZ;
            posArr[b + 3] =
              tipX - dirVecScratch.x * wingBack + perpScratch.x * wingSpread * sign;
            posArr[b + 4] =
              tipY - dirVecScratch.y * wingBack + perpScratch.y * wingSpread * sign;
            posArr[b + 5] =
              tipZ - dirVecScratch.z * wingBack + perpScratch.z * wingSpread * sign;

            colorScratch.copy(warmAccentColor).multiplyScalar(0.9);
            colArr[b] = colorScratch.r;
            colArr[b + 1] = colorScratch.g;
            colArr[b + 2] = colorScratch.b;
            colArr[b + 3] = colorScratch.r * 0.6;
            colArr[b + 4] = colorScratch.g * 0.6;
            colArr[b + 5] = colorScratch.b * 0.6;
            segIdx++;
          }
        };

        if (directedLinkSet.has(`${edge.sourceId}=>${edge.targetId}`)) {
          appendChevron(pA, pB);
        }
        if (directedLinkSet.has(`${edge.targetId}=>${edge.sourceId}`)) {
          appendChevron(pB, pA);
        }
      }
    }

    geo.setDrawRange(0, segIdx * 2);
    if (segIdx > 0) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  });

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (wasDraggedRef.current || e.instanceId === undefined) return;
    const hit = notes[e.instanceId];
    if (hit) {
      document.body.style.cursor = "pointer";
      if (hit.id !== hoveredNoteId) {
        onHoverNote(hit.id);
      }
    }
  };

  const handlePointerOut = () => {
    document.body.style.cursor = "auto";
    if (hoveredNoteId) onHoverNote(null);
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // Critical contract: dragging to orbit must never accidentally select or open a note
    if (wasDraggedRef.current || e.instanceId === undefined) return;
    const hit = notes[e.instanceId];
    if (!hit) return;

    if (e.detail >= 2) {
      // Double-click focuses and smoothly moves camera to the object
      onFocusOrDoubleClickNote(hit.id);
    } else {
      // Single-click selects and updates inspector WITHOUT moving camera
      onSelectNote(hit.id);
    }
  };

  return (
    <group>
      {/* Muted Orbital Paths & Solar-System Guides */}
      <OrbitalGuidesLayer
        rings={targetLayout.orbitalRings}
        activeFolder={activeFolderHighlight}
        visible={showOrbitalGuides}
      />

      {/* Real Markdown Relationship Filaments + Directional Chevrons */}
      <lineSegments
        geometry={lineBuffers}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={2}
      >
        <lineBasicMaterial
          vertexColors
          transparent
          opacity={0.94}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>

      {/* Crisp Glowing Note Star Cores (1 instance = 1 real Markdown note) */}
      <instancedMesh
        key={`cores-${notes.length}`}
        ref={coreMeshRef}
        args={[coreGeo, undefined, Math.max(1, notes.length)]}
        raycast={() => null}
        renderOrder={4}
      >
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Soft Additive Star Glow Halos */}
      <instancedMesh
        key={`halos-${notes.length}`}
        ref={haloMeshRef}
        args={[haloGeo, undefined, Math.max(1, notes.length)]}
        raycast={() => null}
        renderOrder={3}
      >
        <meshBasicMaterial
          map={glowTexture ?? undefined}
          transparent
          opacity={0.85}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Crisp Selection & Direct-Neighbor Reticle Outline Rings */}
      <instancedMesh
        ref={ringMeshRef}
        args={[reticleGeo, undefined, 64]}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={5}
      >
        <meshBasicMaterial
          transparent
          opacity={0.88}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Invisible Generous Raycast Hit Targets */}
      <instancedMesh
        key={`hits-${notes.length}`}
        ref={hitMeshRef}
        args={[hitGeo, undefined, Math.max(1, notes.length)]}
        onPointerMove={handlePointerMove}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <meshBasicMaterial visible={false} />
      </instancedMesh>

      {/* Batched Unresolved Missing WikiLink Ghost Wireframes & Connectors (2 draw calls total) */}
      {mapMode === "graph" && visibleUnresolved.length > 0 && (
        <group>
          <lineSegments geometry={ghostLinesGeo} raycast={() => null}>
            <lineBasicMaterial color="#F595B4" transparent opacity={0.3} />
          </lineSegments>
          <instancedMesh
            key={`ghosts-${visibleUnresolved.length}`}
            ref={ghostMeshRef}
            args={[ghostOctaGeo, undefined, visibleUnresolved.length]}
            frustumCulled={false}
            raycast={() => null}
          >
            <meshBasicMaterial
              color="#F595B4"
              wireframe
              transparent
              opacity={0.72}
            />
          </instancedMesh>
        </group>
      )}
    </group>
  );
}
