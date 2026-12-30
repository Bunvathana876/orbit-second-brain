"use client";

import React, { useEffect, useMemo, useRef } from "react";
import { ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  GalaxyPreset,
  GraphEdge,
  IndexedNote,
  MapMode,
  UnresolvedNode,
} from "@/types/orbit";
import { folderColor } from "@/lib/markdown/parser";
import { SpatialLayoutResult } from "@/lib/spatial/layouts";

interface NoteConstellationsProps {
  notes: IndexedNote[];
  edges: GraphEdge[];
  constellationEdges: GraphEdge[];
  unresolvedNodes: UnresolvedNode[];
  showUnresolved: boolean;
  favorites: string[];
  mapMode: MapMode;
  galaxyPreset: GalaxyPreset;
  targetLayout: SpatialLayoutResult;
  currentPosMapRef: React.MutableRefObject<Map<string, THREE.Vector3>>;
  selectedNoteId: string | null;
  hoveredNoteId: string | null;
  focusedAnchorId: string | null;
  focusedNeighborIds: Set<string>;
  glowIntensity: number;
  paused: boolean;
  lowPower: boolean;
  onHoverNote: (id: string | null) => void;
  onSelectNote: (id: string | null) => void;
  onOpenNote: (id: string) => void;
}

// Soft radial star glow sprite texture generated procedurally in-memory (zero network requests)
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
  grad.addColorStop(0.18, "rgba(255, 250, 240, 0.92)");
  grad.addColorStop(0.42, "rgba(255, 240, 220, 0.34)");
  grad.addColorStop(0.75, "rgba(255, 230, 210, 0.08)");
  grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function NoteConstellations({
  notes,
  edges,
  constellationEdges,
  unresolvedNodes,
  showUnresolved,
  favorites,
  mapMode,
  galaxyPreset,
  targetLayout,
  currentPosMapRef,
  selectedNoteId,
  hoveredNoteId,
  focusedAnchorId,
  focusedNeighborIds,
  glowIntensity,
  paused,
  lowPower,
  onHoverNote,
  onSelectNote,
  onOpenNote,
}: NoteConstellationsProps) {
  const { camera } = useThree();
  const coreMeshRef = useRef<THREE.InstancedMesh>(null);
  const haloMeshRef = useRef<THREE.InstancedMesh>(null);
  const hitMeshRef = useRef<THREE.InstancedMesh>(null);

  const glowTexture = useMemo(() => createStarGlowTexture(), []);
  const favSet = useMemo(() => new Set(favorites), [favorites]);

  useEffect(() => {
    const map = currentPosMapRef.current;
    for (const id of map.keys())
      if (!targetLayout.notePositions[id]) map.delete(id);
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

  const activeEdges = useMemo(() => {
    const realVisible = edges.filter(
      (e) => starColors.has(e.sourceId) && starColors.has(e.targetId)
    );
    const constVisible = constellationEdges.filter(
      (e) => starColors.has(e.sourceId) && starColors.has(e.targetId)
    );

    if (mapMode === "graph") {
      return realVisible;
    }
    if (mapMode === "galaxy") {
      const seen = new Set<string>();
      const merged: GraphEdge[] = [];
      for (const e of realVisible) {
        const pair = [e.sourceId, e.targetId].sort().join("::");
        seen.add(pair);
        merged.push(e);
      }
      for (const c of constVisible) {
        const pair = [c.sourceId, c.targetId].sort().join("::");
        if (!seen.has(pair)) merged.push(c);
      }
      return merged;
    }
    if (!selectedNoteId && !focusedAnchorId) {
      return constVisible;
    }
    const activeAnchor = focusedAnchorId ?? selectedNoteId;
    const extraReal = realVisible.filter(
      (e) => e.sourceId === activeAnchor || e.targetId === activeAnchor
    );
    return [...constVisible, ...extraReal];
  }, [
    constellationEdges,
    edges,
    focusedAnchorId,
    mapMode,
    selectedNoteId,
    starColors,
  ]);

  const hasFocusFilter = Boolean(selectedNoteId || focusedAnchorId);

  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colorScratch = useMemo(() => new THREE.Color(), []);
  const whiteColor = useMemo(() => new THREE.Color("#FFF9EE"), []);
  const mutedColor = useMemo(() => new THREE.Color("#232534"), []);

  const lineBuffers = useMemo(() => {
    const segCount = Math.max(1, activeEdges.length);
    const geo = new THREE.BufferGeometry();
    for (const name of ["position", "color"]) {
      geo.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(segCount * 6), 3)
      );
    }
    geo.setDrawRange(0, activeEdges.length * 2);
    return geo;
  }, [activeEdges.length]);

  useEffect(() => () => lineBuffers.dispose(), [lineBuffers]);
  useEffect(
    () => () => {
      glowTexture?.dispose();
      document.body.style.cursor = "";
    },
    [glowTexture]
  );

  useFrame(({ clock }, delta) => {
    const count = notes.length;
    const coreMesh = coreMeshRef.current;
    const haloMesh = haloMeshRef.current;
    const hitMesh = hitMeshRef.current;
    if (!coreMesh || !hitMesh) return;

    coreMesh.count = hitMesh.count = count;
    if (haloMesh) haloMesh.count = count;
    const posMap = currentPosMapRef.current;
    const pulseTime = clock.elapsedTime;

    for (let i = 0; i < count; i++) {
      const note = notes[i];
      const target = targetLayout.notePositions[note.id] ?? [0, 0, 0];
      let cur = posMap.get(note.id);
      if (!cur) {
        cur = new THREE.Vector3(target[0], target[1], target[2]);
        posMap.set(note.id, cur);
      } else {
        cur.x = THREE.MathUtils.damp(cur.x, target[0], 5.5, delta);
        cur.y = THREE.MathUtils.damp(cur.y, target[1], 5.5, delta);
        cur.z = THREE.MathUtils.damp(cur.z, target[2], 5.5, delta);
      }

      const isSelected = note.id === selectedNoteId;
      const isHovered = note.id === hoveredNoteId;
      const isInFocusNeighborhood =
        !hasFocusFilter || focusedNeighborIds.has(note.id);
      const isFav = favSet.has(note.id);

      const baseScale =
        0.072 + Math.min(0.065, note.degree * 0.011) + (isFav ? 0.016 : 0);
      const pulse =
        isSelected && !lowPower && !paused
          ? 1 + 0.1 * Math.sin(pulseTime * 3.2)
          : 1;
      const highlightMul = isSelected
        ? 1.55
        : isHovered
          ? 1.35
          : hasFocusFilter && isInFocusNeighborhood
            ? 1.18
            : hasFocusFilter
              ? 0.65
              : 1.0;

      // 1. Crisp Star Core
      dummy.position.copy(cur);
      dummy.quaternion.identity();
      dummy.scale.setScalar(baseScale * highlightMul * pulse);
      dummy.updateMatrix();
      coreMesh.setMatrixAt(i, dummy.matrix);

      colorScratch.copy(starColors.get(note.id)!);
      if (isSelected || isHovered) {
        colorScratch.lerp(whiteColor, 0.55);
      } else if (hasFocusFilter && !isInFocusNeighborhood) {
        colorScratch.lerp(mutedColor, 0.72);
      } else {
        colorScratch.lerp(whiteColor, 0.22);
      }
      coreMesh.setColorAt(i, colorScratch);

      // 2. Soft Camera-Facing Star Halo
      if (haloMesh) {
        dummy.position.copy(cur);
        dummy.quaternion.copy(camera.quaternion);
        const haloScale =
          lowPower || galaxyPreset === "minimal"
            ? isSelected || isHovered
              ? baseScale * 7.5
              : 0.001
            : baseScale *
              (isSelected
                ? 15.5
                : isHovered
                  ? 12.0
                  : hasFocusFilter && !isInFocusNeighborhood
                    ? 2.8
                    : 9.2) *
              glowIntensity;
        dummy.scale.setScalar(haloScale);
        dummy.updateMatrix();
        haloMesh.setMatrixAt(i, dummy.matrix);

        colorScratch.copy(starColors.get(note.id)!);
        if (hasFocusFilter && !isInFocusNeighborhood) {
          colorScratch.multiplyScalar(0.18);
        } else if (isSelected) {
          colorScratch.lerp(whiteColor, 0.35);
        }
        haloMesh.setColorAt(i, colorScratch);
      }

      // 3. Generous Invisible Raycast Hit Sphere
      dummy.position.copy(cur);
      dummy.quaternion.identity();
      dummy.scale.setScalar(count > 250 ? 0.36 : 0.62);
      dummy.updateMatrix();
      hitMesh.setMatrixAt(i, dummy.matrix);
    }

    coreMesh.instanceMatrix.needsUpdate = true;
    if (coreMesh.instanceColor) coreMesh.instanceColor.needsUpdate = true;

    if (haloMesh) {
      haloMesh.instanceMatrix.needsUpdate = true;
      if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
    }

    hitMesh.instanceMatrix.needsUpdate = true;

    // Update batched filament LineSegments
    const geo = lineBuffers;
    if (activeEdges.length > 0) {
      const posArr = geo.attributes.position.array;
      const colArr = geo.attributes.color.array;
      const anchor = focusedAnchorId ?? selectedNoteId;

      for (let eIdx = 0; eIdx < activeEdges.length; eIdx++) {
        const edge = activeEdges[eIdx];
        const pA = posMap.get(edge.sourceId);
        const pB = posMap.get(edge.targetId);
        if (!pA || !pB) continue;

        const base = eIdx * 6;
        posArr[base] = pA.x;
        posArr[base + 1] = pA.y;
        posArr[base + 2] = pA.z;
        posArr[base + 3] = pB.x;
        posArr[base + 4] = pB.y;
        posArr[base + 5] = pB.z;

        const colA = starColors.get(edge.sourceId)!;
        const colB = starColors.get(edge.targetId)!;

        const touchesAnchor =
          anchor && (edge.sourceId === anchor || edge.targetId === anchor);
        const bothInFocus =
          hasFocusFilter &&
          focusedNeighborIds.has(edge.sourceId) &&
          focusedNeighborIds.has(edge.targetId);

        let brightness =
          edge.kind === "constellation"
            ? mapMode === "black-hole"
              ? 0.24
              : 0.3
            : mapMode === "graph"
              ? 0.44
              : 0.26;

        if (hasFocusFilter) {
          if (touchesAnchor) {
            brightness = 0.95;
          } else if (bothInFocus) {
            brightness = 0.42;
          } else {
            brightness = 0.05;
          }
        }

        colorScratch.copy(colA);
        if (touchesAnchor) colorScratch.lerp(whiteColor, 0.38);
        colorScratch.multiplyScalar(brightness);
        colArr[base] = colorScratch.r;
        colArr[base + 1] = colorScratch.g;
        colArr[base + 2] = colorScratch.b;

        colorScratch.copy(colB);
        if (touchesAnchor) colorScratch.lerp(whiteColor, 0.38);
        colorScratch.multiplyScalar(brightness);
        colArr[base + 3] = colorScratch.r;
        colArr[base + 4] = colorScratch.g;
        colArr[base + 5] = colorScratch.b;
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }
  });

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined) return;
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
    if (e.instanceId === undefined) return;
    const hit = notes[e.instanceId];
    if (hit) {
      if (e.detail >= 2) {
        onOpenNote(hit.id);
      } else {
        onSelectNote(hit.id);
      }
    }
  };

  const visibleUnresolved = useMemo(() => {
    if (!showUnresolved || notes.length > 100) return [];
    return unresolvedNodes.filter((u) =>
      u.referencedByIds.some((id) => starColors.has(id))
    );
  }, [notes.length, showUnresolved, unresolvedNodes, starColors]);

  return (
    <group>
      {/* Batched Connection Filaments */}
      <lineSegments
        geometry={lineBuffers}
        frustumCulled={false}
        raycast={() => null}
        renderOrder={1}
      >
        <lineBasicMaterial
          vertexColors
          transparent
          opacity={0.92}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </lineSegments>

      {/* Crisp Glowing Note Star Cores (1 instance = 1 real Markdown note) */}
      <instancedMesh
        key={`cores-${notes.length}`}
        ref={coreMeshRef}
        args={[undefined, undefined, Math.max(1, notes.length)]}
        raycast={() => null}
        renderOrder={4}
      >
        <sphereGeometry args={notes.length > 1000 ? [1, 8, 6] : [1, 16, 16]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Soft Additive Star Glow Halos */}
      <instancedMesh
        key={`halos-${notes.length}`}
        ref={haloMeshRef}
        args={[undefined, undefined, Math.max(1, notes.length)]}
        raycast={() => null}
        renderOrder={3}
      >
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={glowTexture ?? undefined}
          transparent
          opacity={0.85}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Invisible Generous Raycast Hit Targets */}
      <instancedMesh
        key={`hits-${notes.length}`}
        ref={hitMeshRef}
        args={[undefined, undefined, Math.max(1, notes.length)]}
        onPointerMove={handlePointerMove}
        onPointerOut={handlePointerOut}
        onClick={handleClick}
      >
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial visible={false} />
      </instancedMesh>

      {/* Unresolved Missing WikiLink Ghost Wireframes */}
      {mapMode !== "black-hole" &&
        visibleUnresolved.map((ghost) => {
          const gPos = targetLayout.unresolvedPositions[ghost.id] ?? [0, -5, 0];
          const refPos =
            targetLayout.notePositions[ghost.referencedByIds[0]] ?? gPos;
          return (
            <group key={ghost.id}>
              <GhostLine from={refPos} to={gPos} />
              <mesh position={gPos} raycast={() => null}>
                <octahedronGeometry args={[0.14, 0]} />
                <meshBasicMaterial
                  color="#FC92B5"
                  wireframe
                  transparent
                  opacity={0.75}
                />
              </mesh>
            </group>
          );
        })}
    </group>
  );
}

function GhostLine({ from, to }: { from: number[]; to: number[] }) {
  const geometry = useMemo(() => {
    const points = new Float32Array([...from, ...to]);
    return new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.BufferAttribute(points, 3)
    );
  }, [from, to]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} raycast={() => null}>
      <lineBasicMaterial color="#FC92B5" transparent opacity={0.35} />
    </lineSegments>
  );
}
