"use client";

import React, { useCallback, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import { CameraPose, MapMode, SceneCameraPreset } from "@/types/orbit";
import { Vec3Tuple } from "@/lib/spatial/layouts";
import type { SceneActivityBus } from "@/components/three/RenderScheduler";

interface CameraRigProps {
  mapMode: MapMode;
  autoOrbit: boolean;
  paused: boolean;
  lowPower: boolean;
  inspectorOpen: boolean;
  navigatorVisible: boolean;
  focusTargetPosition: Vec3Tuple | null;
  focusTransitionSeq: number;
  focusDistance?: number;
  recenterSignal: number;
  zoomDeltaSignal: { seq: number; delta: number };
  cameraPresetSignal: { seq: number; preset: SceneCameraPreset };
  restorePoseSignal: { seq: number; pose: CameraPose | null };
  liveCameraPoseRef: React.MutableRefObject<CameraPose>;
  activityBus: SceneActivityBus;
}

export const DEFAULT_CAMERA_BY_MODE: Record<MapMode, CameraPose> = {
  // Low, slightly tilted Gargantua framing: disc ~72% scene width, shadow ~21% shorter dimension
  "black-hole": { position: [0, 3.15, 21.8], target: [0, 0, 0] },
  // Tilted Milky Way spiral view filling ~78% scene width
  galaxy: { position: [0, 9.3, 34.4], target: [0, 0, 0] },
  // Calm Solar-System ecliptic graph overview
  graph: { position: [0, 7.6, 22.8], target: [0, 0, 0] },
};

function getCameraPresetPose(
  mode: MapMode,
  preset: SceneCameraPreset
): CameraPose {
  if (mode === "black-hole") {
    switch (preset) {
      case "edge-on":
        return { position: [0, 0.34, 21.9], target: [0, 0, 0] };
      case "overhead":
        return { position: [0, 23.2, 0.55], target: [0, 0, 0] };
      case "close":
        return { position: [-2.4, 1.65, 11.4], target: [-0.4, 0.05, 0] };
      case "tilted":
      default:
        return DEFAULT_CAMERA_BY_MODE["black-hole"];
    }
  }

  if (mode === "galaxy") {
    // Matches exact tilted galactic north pole N = (0.1777, 0.8908, 0.4176) of GALAXY_TILT_EULER = [0.46, 0.12, -0.18]
    switch (preset) {
      case "edge-on":
        // Exact 0-degree equatorial alignment orthogonal to N: reveals 3D core bulge & dark dust rift!
        return { position: [0, -13.6, 29.0], target: [0, 0, 0] };
      case "overhead":
        // Face-on straight down galactic spin axis N
        return { position: [6.7, 33.6, 15.7], target: [0, 0, 0] };
      case "close":
        return { position: [0, 4.4, 11.8], target: [0, 0, 0] };
      case "tilted":
      default:
        return DEFAULT_CAMERA_BY_MODE.galaxy;
    }
  }

  // Graph mode
  switch (preset) {
    case "edge-on":
      return { position: [0, 0.95, 21.5], target: [0, 0, 0] };
    case "overhead":
      return { position: [0, 24.0, 0.6], target: [0, 0, 0] };
    case "close":
      return { position: [0, 4.4, 12.6], target: [0, 0, 0] };
    case "tilted":
    default:
      return DEFAULT_CAMERA_BY_MODE.graph;
  }
}

interface ActiveTransition {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

export function CameraRig({
  mapMode,
  autoOrbit,
  paused,
  lowPower,
  inspectorOpen,
  navigatorVisible,
  focusTargetPosition,
  focusTransitionSeq,
  focusDistance = 10.2,
  recenterSignal,
  zoomDeltaSignal,
  cameraPresetSignal,
  restorePoseSignal,
  liveCameraPoseRef,
  activityBus,
}: CameraRigProps) {
  const { camera, size, gl, set, get } = useThree();
  const framingOffset = useRef(0);
  const controls = useMemo(() => new OrbitControlsImpl(camera), [camera]);
  const controlsRef = useRef<OrbitControlsImpl | null>(controls);
  controlsRef.current = controls;
  const suppressChangeWakeRef = useRef(false);
  const prevCamPosRef = useRef(new THREE.Vector3());
  const prevTargetRef = useRef(new THREE.Vector3());
  const hasPrevPoseRef = useRef(false);

  const transitionRef = useRef<ActiveTransition | null>(null);
  const isUserInteractingRef = useRef(false);
  const prevModeRef = useRef<MapMode>(mapMode);
  const perModeMemoryRef = useRef<Partial<Record<MapMode, CameraPose>>>({});
  const lastRecenterSeqRef = useRef(0);
  const lastPresetSeqRef = useRef(0);
  const lastRestoreSeqRef = useRef(0);
  const lastZoomSeqRef = useRef(0);

  // Configure and bind OrbitControls directly so RenderScheduler has full control over
  // interaction FPS (30 Eco / 60 Balanced), idle throttling (10-15 FPS), and 0 FPS static rest.
  useEffect(() => {
    controls.enableDamping = true;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.82;
    controls.panSpeed = 0.72;
    controls.screenSpacePanning = true;
    controls.minDistance = 2.5;
    controls.maxDistance = 64;
    controls.autoRotate = false;
    controls.connect(gl.domElement);

    const prevControls = get().controls;
    set({ controls });

    const onStart = () => {
      isUserInteractingRef.current = true;
      transitionRef.current = null;
      activityBus.setInteracting(true);
    };
    const onEnd = () => {
      isUserInteractingRef.current = false;
      activityBus.setInteracting(false);
      activityBus.notifyCameraMoving(true);
      activityBus.requestFrames(4, true);
    };
    const onChange = () => {
      if (suppressChangeWakeRef.current) return;
      activityBus.notifyCameraMoving(true);
      activityBus.requestFrames(2, isUserInteractingRef.current);
    };

    controls.addEventListener("start", onStart);
    controls.addEventListener("end", onEnd);
    controls.addEventListener("change", onChange);

    return () => {
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
      controls.removeEventListener("change", onChange);
      controls.dispose();
      set({ controls: prevControls });
    };
  }, [activityBus, controls, get, gl, set]);

  useEffect(() => {
    controls.dampingFactor = paused ? 0.38 : 0.072;
  }, [controls, paused]);

  useEffect(() => {
    if (size.width && size.height) {
      camera.zoom = Math.min(1, size.width / size.height / (size.width < 640 ? 1.5 : 1.15));
      camera.updateProjectionMatrix();
    }
  }, [camera, size.width, size.height]);

  const startTransition = useCallback(
    (toPos: Vec3Tuple, toTarget: Vec3Tuple, durationSec = 0.74) => {
      const currentTarget = controlsRef.current
        ? controlsRef.current.target.clone()
        : new THREE.Vector3(0, 0, 0);
      transitionRef.current = {
        fromPos: camera.position.clone(),
        fromTarget: currentTarget,
        toPos: new THREE.Vector3(toPos[0], toPos[1], toPos[2]),
        toTarget: new THREE.Vector3(toTarget[0], toTarget[1], toTarget[2]),
        elapsed: 0,
        duration: durationSec,
      };
      activityBus.notifyCameraMoving(true);
      activityBus.requestFrames(4, true);
    },
    [activityBus, camera]
  );

  // Interrupt active camera transition immediately on wheel / trackpad pinch
  useEffect(() => {
    const dom = gl.domElement;
    const cancelOnWheel = () => {
      transitionRef.current = null;
      activityBus.notifyCameraMoving(true);
      activityBus.requestFrames(4, true);
    };
    dom.addEventListener("wheel", cancelOnWheel, { passive: true });
    return () => dom.removeEventListener("wheel", cancelOnWheel);
  }, [activityBus, gl]);

  // Preserve per-mode camera states across mode changes (short eased transition, no flash/jump)
  useEffect(() => {
    const prev = prevModeRef.current;
    if (prev === mapMode) return;

    // Save pose from the mode we are leaving
    const curTarget = controlsRef.current?.target;
    perModeMemoryRef.current[prev] = {
      position: [camera.position.x, camera.position.y, camera.position.z],
      target: curTarget ? [curTarget.x, curTarget.y, curTarget.z] : [0, 0, 0],
    };

    prevModeRef.current = mapMode;
    const remembered =
      perModeMemoryRef.current[mapMode] ?? DEFAULT_CAMERA_BY_MODE[mapMode];
    startTransition(remembered.position, remembered.target, 0.62);
  }, [camera, mapMode, startTransition]);

  // Explicit Focus transition (~740ms) — never triggered on plain single-click selection!
  useEffect(() => {
    if (focusTransitionSeq === 0 || !focusTargetPosition) return;
    const targetVec = new THREE.Vector3(
      focusTargetPosition[0],
      focusTargetPosition[1],
      focusTargetPosition[2]
    );

    if (mapMode === "graph" && targetVec.lengthSq() < 0.01) {
      // Focused Solar-System Orrery centered at [0, 0, 0]
      const offsetRight = inspectorOpen && size.width >= 1024 ? 0.85 : 0;
      startTransition(
        [offsetRight, focusDistance * 0.54, focusDistance * 0.842],
        [offsetRight, 0, 0],
        0.75
      );
      return;
    }

    const curTarget = controlsRef.current?.target ?? new THREE.Vector3();
    const viewOffset = camera.position.clone().sub(curTarget);
    if (viewOffset.lengthSq() < 0.01) {
      viewOffset.set(0, 2.4, focusDistance);
    } else {
      viewOffset.normalize().multiplyScalar(focusDistance);
      // Keep gently elevated so accretion/galaxy depth stays legible
      if (Math.abs(viewOffset.y) < 1.1) viewOffset.y = 1.6;
    }

    // Offset slightly right when Right Inspector is open on desktop so focused object sits clear of inspector
    if (inspectorOpen && size.width >= 1024) {
      const rightDir = new THREE.Vector3()
        .crossVectors(new THREE.Vector3(0, 1, 0), viewOffset)
        .normalize();
      targetVec.addScaledVector(rightDir, 1.05);
    }

    const destPos = targetVec.clone().add(viewOffset);
    startTransition(
      [destPos.x, destPos.y, destPos.z],
      [targetVec.x, targetVec.y, targetVec.z],
      0.75
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTransitionSeq]);

  // Overview / Recenter signal (strictly guarded by sequence increment so mode switches don't re-fire old signals!)
  useEffect(() => {
    if (recenterSignal === 0 || recenterSignal === lastRecenterSeqRef.current) return;
    lastRecenterSeqRef.current = recenterSignal;
    const def = DEFAULT_CAMERA_BY_MODE[mapMode];
    perModeMemoryRef.current[mapMode] = def;
    startTransition(def.position, def.target, 0.68);
  }, [mapMode, recenterSignal, startTransition]);

  // View Camera Presets (Tilted, Edge-on, Overhead, Close)
  useEffect(() => {
    if (
      cameraPresetSignal.seq === 0 ||
      cameraPresetSignal.seq === lastPresetSeqRef.current
    )
      return;
    lastPresetSeqRef.current = cameraPresetSignal.seq;
    const pose = getCameraPresetPose(mapMode, cameraPresetSignal.preset);
    perModeMemoryRef.current[mapMode] = pose;
    startTransition(pose.position, pose.target, 0.72);
  }, [cameraPresetSignal, mapMode, startTransition]);

  // Exact Back History Restore
  useEffect(() => {
    if (
      restorePoseSignal.seq === 0 ||
      restorePoseSignal.seq === lastRestoreSeqRef.current ||
      !restorePoseSignal.pose
    )
      return;
    lastRestoreSeqRef.current = restorePoseSignal.seq;
    const { position, target } = restorePoseSignal.pose;
    perModeMemoryRef.current[mapMode] = restorePoseSignal.pose;
    startTransition(position, target, 0.68);
  }, [mapMode, restorePoseSignal, startTransition]);

  // Zoom +/- HUD buttons
  useEffect(() => {
    if (
      zoomDeltaSignal.seq === 0 ||
      zoomDeltaSignal.seq === lastZoomSeqRef.current
    )
      return;
    lastZoomSeqRef.current = zoomDeltaSignal.seq;
    const controls = controlsRef.current;
    if (!controls) return;
    const target = controls.target;
    const dir = camera.position.clone().sub(target);
    const curLen = dir.length();
    const factor = zoomDeltaSignal.delta > 0 ? 0.78 : 1.26;
    const nextLen = THREE.MathUtils.clamp(curLen * factor, 2.6, 62);
    dir.normalize().multiplyScalar(nextLen);
    const dest = target.clone().add(dir);
    startTransition(
      [dest.x, dest.y, dest.z],
      [target.x, target.y, target.z],
      0.38
    );
  }, [camera, startTransition, zoomDeltaSignal]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const safeDelta = Math.min(delta, 0.08);
    let framingMoving = false;

    // Center the disc in the space beside the navigator. Selection never shifts it.
    if (camera instanceof THREE.PerspectiveCamera) {
      const sheetOffset = size.width < 640 && size.height > size.width ? size.height * 0.15 : 0;
      const offset = navigatorVisible && size.width >= 1024 && mapMode !== "graph" ? 92 : 0;
      const next = THREE.MathUtils.damp(framingOffset.current, offset, 10, safeDelta);
      const settled = Math.abs(offset - next) < 0.1;
      framingOffset.current = settled ? offset : next;
      framingMoving = !settled;
      if (
        camera.view?.offsetX !== -framingOffset.current ||
        camera.view.offsetY !== sheetOffset ||
        camera.view.width !== size.width ||
        camera.view.height !== size.height
      ) {
        camera.setViewOffset(size.width, size.height, -framingOffset.current, sheetOffset, size.width, size.height);
      }
    }

    const tr = transitionRef.current;
    if (!isUserInteractingRef.current && tr) {
      tr.elapsed += Math.min(safeDelta, 0.06);
      const u = Math.min(1, tr.elapsed / Math.max(0.1, tr.duration));
      // Smooth cubic ease-in-out / ease-out blend
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;

      camera.position.lerpVectors(tr.fromPos, tr.toPos, ease);
      controls.target.lerpVectors(tr.fromTarget, tr.toTarget, ease);

      if (u >= 1) {
        camera.position.copy(tr.toPos);
        controls.target.copy(tr.toTarget);
        transitionRef.current = null;
      }
    }

    // Advance OrbitControls damping while suppressing self-induced wakeups on idle auto-orbit
    suppressChangeWakeRef.current = true;
    controls.update();
    suppressChangeWakeRef.current = false;

    // Gentle time-based ambient orbit (applied directly instead of OrbitControls.autoRotate so
    // OrbitControls never defeats demand-mode idle FPS throttling).
    const wantsAutoRotate =
      autoOrbit &&
      mapMode !== "graph" &&
      !paused &&
      !lowPower &&
      !isUserInteractingRef.current &&
      !transitionRef.current;

    // Detect camera damping motion BEFORE applying steady ambient orbit
    let dampingMoving = false;
    if (hasPrevPoseRef.current) {
      const posMoveSq = camera.position.distanceToSquared(prevCamPosRef.current);
      const tgtMoveSq = controls.target.distanceToSquared(prevTargetRef.current);
      if (posMoveSq > 1e-6 || tgtMoveSq > 1e-6) {
        dampingMoving = true;
      }
    }

    if (wantsAutoRotate && !dampingMoving) {
      const orbitSpeed = mapMode === "black-hole" ? 0.16 : 0.12;
      const angle = ((2 * Math.PI) / 60) * orbitSpeed * Math.min(delta, 0.12);
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const ox = camera.position.x - controls.target.x;
      const oz = camera.position.z - controls.target.z;
      camera.position.x = controls.target.x + ox * cosA + oz * sinA;
      camera.position.z = controls.target.z - ox * sinA + oz * cosA;
      camera.lookAt(controls.target);
      suppressChangeWakeRef.current = true;
      controls.update();
      suppressChangeWakeRef.current = false;
    }

    prevCamPosRef.current.copy(camera.position);
    prevTargetRef.current.copy(controls.target);
    hasPrevPoseRef.current = true;

    activityBus.notifyCameraMoving(
      Boolean(transitionRef.current) || framingMoving || dampingMoving
    );

    // Record live camera pose for Back history snapshots without React state updates
    liveCameraPoseRef.current.position[0] = camera.position.x;
    liveCameraPoseRef.current.position[1] = camera.position.y;
    liveCameraPoseRef.current.position[2] = camera.position.z;
    liveCameraPoseRef.current.target[0] = controls.target.x;
    liveCameraPoseRef.current.target[1] = controls.target.y;
    liveCameraPoseRef.current.target[2] = controls.target.z;
  }, -2);

  return null;
}
