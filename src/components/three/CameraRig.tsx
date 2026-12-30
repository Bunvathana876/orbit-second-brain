"use client";

import React, { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { MapMode } from "@/types/orbit";
import { Vec3Tuple } from "@/lib/spatial/layouts";

interface CameraRigProps {
  mapMode: MapMode;
  autoOrbit: boolean;
  paused: boolean;
  lowPower: boolean;
  focusPosition: Vec3Tuple | null;
  recenterSignal: number;
  zoomDeltaSignal: { seq: number; delta: number };
}

const DEFAULT_CAMERA_BY_MODE: Record<
  MapMode,
  { pos: Vec3Tuple; target: Vec3Tuple }
> = {
  "black-hole": { pos: [0, 4.2, 29.5], target: [0, 0, 0] },
  galaxy: { pos: [0, 3.2, 27.5], target: [0, 0, 0] },
  graph: { pos: [0, 4.5, 33.5], target: [0, 0, 0] },
};

export function CameraRig({
  mapMode,
  autoOrbit,
  paused,
  lowPower,
  focusPosition,
  recenterSignal,
  zoomDeltaSignal,
}: CameraRigProps) {
  const { camera, size } = useThree();
  useEffect(() => {
    if (size.width && size.height) {
      camera.zoom = Math.min(1, size.width / size.height / 1.15);
      camera.updateProjectionMatrix();
    }
  }, [camera, size.width, size.height]);
  const controlsRef = useRef<OrbitControlsImpl>(null);

  const desiredTargetRef = useRef<THREE.Vector3 | null>(null);
  const desiredCamPosRef = useRef<THREE.Vector3 | null>(null);
  const isUserInteractingRef = useRef(false);
  const prevModeRef = useRef<MapMode>(mapMode);

  // Smoothly frame a focused star or constellation cluster when requested,
  // while preserving camera state when simply opening/closing the editor drawer.
  useEffect(() => {
    if (!focusPosition) return;
    const target = new THREE.Vector3(
      focusPosition[0],
      focusPosition[1],
      focusPosition[2]
    );
    desiredTargetRef.current = target;

    const currentOffset = camera.position
      .clone()
      .sub(controlsRef.current?.target ?? new THREE.Vector3());
    if (currentOffset.lengthSq() < 0.01) {
      currentOffset.set(0, 2.5, 11);
    } else {
      currentOffset.normalize().multiplyScalar(11.5);
    }
    desiredCamPosRef.current = target.clone().add(currentOffset);
  }, [camera, focusPosition]);

  // Reset camera cleanly on Recenter button click
  useEffect(() => {
    if (recenterSignal === 0) return;
    const preset = DEFAULT_CAMERA_BY_MODE[mapMode];
    desiredTargetRef.current = new THREE.Vector3(...preset.target);
    desiredCamPosRef.current = new THREE.Vector3(...preset.pos);
  }, [mapMode, recenterSignal]);

  // Gentle re-framing only when switching top-level mapMode if deeply zoomed into an outer cluster
  useEffect(() => {
    if (prevModeRef.current === mapMode) return;
    prevModeRef.current = mapMode;
    const preset = DEFAULT_CAMERA_BY_MODE[mapMode];
    desiredTargetRef.current = new THREE.Vector3(...preset.target);
    desiredCamPosRef.current = new THREE.Vector3(...preset.pos);
  }, [mapMode]);

  // Zoom +/- HUD buttons
  useEffect(() => {
    if (zoomDeltaSignal.seq === 0) return;
    const controls = controlsRef.current;
    if (!controls) return;
    const target = controls.target;
    const dir = camera.position.clone().sub(target);
    const curLen = dir.length();
    const factor = zoomDeltaSignal.delta > 0 ? 0.78 : 1.26;
    const nextLen = THREE.MathUtils.clamp(curLen * factor, 4.5, 58);
    dir.normalize().multiplyScalar(nextLen);
    desiredTargetRef.current = target.clone();
    desiredCamPosRef.current = target.clone().add(dir);
  }, [camera, zoomDeltaSignal]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;

    if (
      !isUserInteractingRef.current &&
      (desiredTargetRef.current || desiredCamPosRef.current)
    ) {
      if (desiredTargetRef.current) {
        controls.target.lerp(
          desiredTargetRef.current,
          1 - Math.exp(-5.5 * delta)
        );
        if (controls.target.distanceTo(desiredTargetRef.current) < 0.03) {
          controls.target.copy(desiredTargetRef.current);
          desiredTargetRef.current = null;
        }
      }

      if (desiredCamPosRef.current) {
        camera.position.lerp(
          desiredCamPosRef.current,
          1 - Math.exp(-5.0 * delta)
        );
        if (camera.position.distanceTo(desiredCamPosRef.current) < 0.05) {
          camera.position.copy(desiredCamPosRef.current);
          desiredCamPosRef.current = null;
        }
      }
    }

    controls.autoRotate =
      autoOrbit &&
      !paused &&
      !lowPower &&
      !isUserInteractingRef.current &&
      !desiredCamPosRef.current &&
      !desiredTargetRef.current;
  }, -2); // Set the target before drei updates controls at priority -1.

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={paused ? 0.4 : 0.065}
      rotateSpeed={0.68}
      zoomSpeed={0.85}
      panSpeed={0.7}
      minDistance={4.2}
      maxDistance={60}
      autoRotateSpeed={mapMode === "black-hole" ? 0.28 : 0.36}
      onStart={() => {
        isUserInteractingRef.current = true;
        desiredCamPosRef.current = null;
        desiredTargetRef.current = null;
      }}
      onEnd={() => {
        isUserInteractingRef.current = false;
      }}
    />
  );
}
