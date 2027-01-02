"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type {
  EffectiveQualityTier,
  MapMode,
  PerformanceProfile,
  RenderActivityState,
} from "@/types/orbit";
import {
  AutoTierController,
  perfTelemetryStore,
  QUALITY_PRESETS,
} from "@/lib/spatial/performance";

export interface SceneActivityBus {
  interacting: boolean;
  cameraMoving: boolean;
  layoutMoving: boolean;
  modeFading: boolean;
  lastInteractionAt: number;
  staticFramesRemaining: number;
  requestFrames: (count?: number, markInteraction?: boolean) => void;
  setInteracting: (active: boolean) => void;
  notifyCameraMoving: (moving: boolean) => void;
  notifyLayoutMoving: (moving: boolean) => void;
  notifyModeFading: (fading: boolean) => void;
}

export function createSceneActivityBus(): SceneActivityBus {
  const bus: SceneActivityBus = {
    interacting: false,
    cameraMoving: false,
    layoutMoving: false,
    modeFading: false,
    lastInteractionAt: typeof performance !== "undefined" ? performance.now() : 0,
    staticFramesRemaining: 3,
    requestFrames(count = 2, markInteraction = false) {
      bus.staticFramesRemaining = Math.max(bus.staticFramesRemaining, count);
      if (markInteraction) {
        bus.lastInteractionAt = performance.now();
      }
    },
    setInteracting(active: boolean) {
      bus.interacting = active;
      bus.lastInteractionAt = performance.now();
      if (active) bus.staticFramesRemaining = Math.max(bus.staticFramesRemaining, 2);
    },
    notifyCameraMoving(moving: boolean) {
      bus.cameraMoving = moving;
    },
    notifyLayoutMoving(moving: boolean) {
      bus.layoutMoving = moving;
    },
    notifyModeFading(fading: boolean) {
      bus.modeFading = fading;
    },
  };
  return bus;
}

interface RenderSchedulerProps {
  bus: SceneActivityBus;
  profile: PerformanceProfile;
  effectiveTier: EffectiveQualityTier;
  onAutoTierChange: (tier: EffectiveQualityTier) => void;
  mapMode: MapMode;
  paused: boolean;
  prefersReducedMotion: boolean;
  isHiddenOrCovered: boolean;
  drawerOpen: boolean;
  hasPulsingSelection: boolean;
  sceneRevisionKey: string;
}

interface BatteryManagerLike {
  charging: boolean;
  level: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface PerformanceMemoryLike {
  usedJSHeapSize?: number;
}

const ACTIVE_ANIM_WINDOW_MS = 3000;

/**
 * Single centralized demand-rendering scheduler for Orbit's Three.js canvas.
 *
 * Drives R3F `frameloop="demand"` using a single gated timer/rAF so:
 * - Active drag/zoom/transitions run smoothly up to profile interaction FPS (60 / 30).
 * - Ambient Black Hole & Galaxy animations step down cleanly (active 30 FPS -> idle 10-15 FPS).
 * - Docked note editing throttles background rendering to low idle FPS (8-12 FPS).
 * - Paused, reduced-motion, static Graph, hidden tab, covered reader, and List view render 0 continuous FPS.
 */
export function RenderScheduler({
  bus,
  profile,
  effectiveTier,
  onAutoTierChange,
  mapMode,
  paused,
  prefersReducedMotion,
  isHiddenOrCovered,
  drawerOpen,
  hasPulsingSelection,
  sceneRevisionKey,
}: RenderSchedulerProps) {
  const { gl, invalidate, size } = useThree();

  const timerRef = useRef<number | null>(null);
  const idleFpsZeroTimerRef = useRef<number | null>(null);
  const autoControllerRef = useRef<AutoTierController | null>(null);
  if (!autoControllerRef.current) {
    autoControllerRef.current = new AutoTierController();
  }
  const lowBatteryRef = useRef(false);

  // Actual rendered FPS + Auto-tier frame-cost sampling
  const frameCountRef = useRef(0);
  const sampleStartRef = useRef(0);
  const frameCpuAccumRef = useRef(0);
  const lastStateRef = useRef<RenderActivityState>("idle");
  const lastFrameWallRef = useRef(0);

  // Keep latest props accessible inside timer callbacks without restarting effects unnecessarily
  const propsRef = useRef({
    profile,
    effectiveTier,
    onAutoTierChange,
    mapMode,
    paused,
    prefersReducedMotion,
    isHiddenOrCovered,
    drawerOpen,
    hasPulsingSelection,
  });
  propsRef.current = {
    profile,
    effectiveTier,
    onAutoTierChange,
    mapMode,
    paused,
    prefersReducedMotion,
    isHiddenOrCovered,
    drawerOpen,
    hasPulsingSelection,
  };

  // Optional Battery Status API signal (strictly guarded — never assumed supported)
  useEffect(() => {
    if (profile !== "auto" || typeof navigator === "undefined") {
      lowBatteryRef.current = false;
      return;
    }
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    if (typeof nav.getBattery !== "function") return;

    let disposed = false;
    let batteryRef: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (!batteryRef) return;
      lowBatteryRef.current = !batteryRef.charging && batteryRef.level <= 0.25;
    };

    nav
      .getBattery()
      .then((battery) => {
        if (disposed) return;
        batteryRef = battery;
        syncBattery();
        battery.addEventListener?.("chargingchange", syncBattery);
        battery.addEventListener?.("levelchange", syncBattery);
      })
      .catch(() => {
        lowBatteryRef.current = false;
      });

    return () => {
      disposed = true;
      batteryRef?.removeEventListener?.("chargingchange", syncBattery);
      batteryRef?.removeEventListener?.("levelchange", syncBattery);
    };
  }, [profile]);

  const computeTarget = (now: number): {
    state: RenderActivityState;
    targetFps: number;
  } => {
    const p = propsRef.current;
    if (p.isHiddenOrCovered) {
      return { state: "hidden", targetFps: 0 };
    }

    const preset = QUALITY_PRESETS[p.effectiveTier];
    const activelyUpdating =
      bus.interacting ||
      bus.cameraMoving ||
      bus.layoutMoving ||
      bus.modeFading ||
      bus.staticFramesRemaining > 0;

    if (activelyUpdating) {
      return { state: "active", targetFps: preset.interactionFps };
    }

    if (p.paused || p.prefersReducedMotion) {
      return { state: "paused", targetFps: 0 };
    }

    if (!preset.ambientAnimation) {
      return { state: "idle", targetFps: 0 };
    }

    if (p.mapMode === "graph") {
      // Graph mode is completely stationary when settled and no star is pulsing
      if (p.hasPulsingSelection && preset.allowStarPulse) {
        return { state: "idle", targetFps: 10 };
      }
      return { state: "idle", targetFps: 0 };
    }

    if (p.drawerOpen) {
      return { state: "idle", targetFps: preset.drawerBgFps };
    }

    if (now - bus.lastInteractionAt < ACTIVE_ANIM_WINDOW_MS) {
      return { state: "animating", targetFps: preset.activeAnimFps };
    }

    return { state: "idle", targetFps: preset.idleAnimFps };
  };

  const clearScheduledTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const scheduleNextFrame = () => {
    clearScheduledTimer();
    const now = performance.now();
    const { state, targetFps } = computeTarget(now);
    lastStateRef.current = state;

    if (targetFps <= 0) {
      // Zero continuous rendering: publish 0 FPS cleanly if a subscriber is watching
      if (perfTelemetryStore.hasSubscribers()) {
        if (idleFpsZeroTimerRef.current !== null) {
          window.clearTimeout(idleFpsZeroTimerRef.current);
        }
        idleFpsZeroTimerRef.current = window.setTimeout(() => {
          idleFpsZeroTimerRef.current = null;
          if (lastStateRef.current === "paused" || lastStateRef.current === "hidden" || computeTarget(performance.now()).targetFps === 0) {
            const detailed = perfTelemetryStore.hasDetailedSubscribers();
            const perfMem = detailed
              ? (performance as Performance & { memory?: PerformanceMemoryLike }).memory
              : undefined;
            perfTelemetryStore.publish({
              fps: 0,
              renderState: lastStateRef.current,
              profile: propsRef.current.profile,
              effectiveTier: propsRef.current.effectiveTier,
              dpr: Number(gl.getPixelRatio().toFixed(2)),
              rendererKind: "webgl",
              ...(detailed
                ? {
                    drawCalls: gl.info.render.calls,
                    triangles: gl.info.render.triangles,
                    geometries: gl.info.memory.geometries,
                    textures: gl.info.memory.textures,
                    jsHeapMiB:
                      typeof perfMem?.usedJSHeapSize === "number"
                        ? Number((perfMem.usedJSHeapSize / 1048576).toFixed(1))
                        : null,
                  }
                : {}),
            });
          }
        }, 500);
      }
      return;
    }

    if (idleFpsZeroTimerRef.current !== null) {
      window.clearTimeout(idleFpsZeroTimerRef.current);
      idleFpsZeroTimerRef.current = null;
    }

    const intervalMs = 1000 / targetFps;
    const elapsedSinceLast = now - lastFrameWallRef.current;
    // For 60 FPS active interaction, schedule immediately on the next display frame (0ms delay -> R3F rAF)
    const delayMs =
      targetFps >= 58 ? 0 : Math.max(4, Math.round(intervalMs - elapsedSinceLast));

    if (delayMs === 0) {
      invalidate();
    } else {
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (!propsRef.current.isHiddenOrCovered) {
          invalidate();
        }
      }, delayMs);
    }
  };

  // Wire bus wakeups so camera/pointer/interaction events immediately trigger demand rendering
  useEffect(() => {
    const origRequest = bus.requestFrames;
    const origSetInteracting = bus.setInteracting;

    bus.requestFrames = (count = 2, markInteraction = false) => {
      origRequest(count, markInteraction);
      if (!propsRef.current.isHiddenOrCovered) {
        clearScheduledTimer();
        invalidate();
      }
    };
    bus.setInteracting = (active: boolean) => {
      origSetInteracting(active);
      if (!propsRef.current.isHiddenOrCovered) {
        clearScheduledTimer();
        invalidate();
      }
    };

    const dom = gl.domElement;
    const wakeOnPointerDown = () => bus.requestFrames(2, true);
    const wakeOnWheel = () => bus.requestFrames(3, true);
    const wakeOnPointerUp = () => {
      if (bus.interacting) bus.requestFrames(2, true);
    };

    dom.addEventListener("pointerdown", wakeOnPointerDown, { passive: true });
    dom.addEventListener("wheel", wakeOnWheel, { passive: true });
    window.addEventListener("pointerup", wakeOnPointerUp, { passive: true });

    return () => {
      bus.requestFrames = origRequest;
      bus.setInteracting = origSetInteracting;
      dom.removeEventListener("pointerdown", wakeOnPointerDown);
      dom.removeEventListener("wheel", wakeOnWheel);
      window.removeEventListener("pointerup", wakeOnPointerUp);
      clearScheduledTimer();
      if (idleFpsZeroTimerRef.current !== null) {
        window.clearTimeout(idleFpsZeroTimerRef.current);
        idleFpsZeroTimerRef.current = null;
      }
      if (perfTelemetryStore.hasSubscribers()) {
        perfTelemetryStore.publish({
          fps: 0,
          renderState: "hidden",
          drawCalls: 0,
          triangles: 0,
          geometries: 0,
          textures: 0,
        });
      }
    };
  }, [bus, gl, invalidate]);

  // Wake canvas cleanly whenever visibility, size, mode, profile, or scene revision changes
  useEffect(() => {
    if (isHiddenOrCovered) {
      clearScheduledTimer();
      lastStateRef.current = "hidden";
      if (perfTelemetryStore.hasSubscribers()) {
        perfTelemetryStore.publish({
          fps: 0,
          renderState: "hidden",
          profile,
          effectiveTier,
        });
      }
      return;
    }
    bus.requestFrames(2, false);
  }, [
    bus,
    drawerOpen,
    effectiveTier,
    hasPulsingSelection,
    isHiddenOrCovered,
    mapMode,
    paused,
    prefersReducedMotion,
    profile,
    sceneRevisionKey,
    size.height,
    size.width,
  ]);

  // Reset Auto controller when switching into auto mode
  useEffect(() => {
    if (profile === "auto") {
      autoControllerRef.current?.reset(
        prefersReducedMotion || lowBatteryRef.current ? "eco" : "balanced"
      );
    }
  }, [prefersReducedMotion, profile]);

  // Record start of frame update work (priority -3 runs before CameraRig at -2 and scene at 0)
  const frameStartRef = useRef(0);
  useFrame(() => {
    frameStartRef.current = performance.now();
  }, -3);

  // Single post-update frame hook (priority 0 mounted LAST so it runs after all scene updates
  // while preserving R3F's automatic gl.render(scene, camera)).
  useFrame(() => {
    const now = performance.now();
    const frameCpuMs =
      frameStartRef.current > 0 ? Math.max(0, now - frameStartRef.current) : 0;
    lastFrameWallRef.current = now;

    if (bus.staticFramesRemaining > 0) {
      bus.staticFramesRemaining -= 1;
    }

    // Telemetry & auto-tier evaluation (bounded ~750ms sampling window)
    if (sampleStartRef.current === 0) {
      sampleStartRef.current = now;
    }
    frameCountRef.current += 1;
    frameCpuAccumRef.current += frameCpuMs;

    const elapsedMs = now - sampleStartRef.current;
    if (elapsedMs >= 750) {
      const measuredFps = Math.min(
        120,
        Math.max(0, Math.round((frameCountRef.current * 1000) / elapsedMs))
      );
      const avgCpuMs = frameCpuAccumRef.current / Math.max(1, frameCountRef.current);

      if (propsRef.current.profile === "auto" && autoControllerRef.current) {
        const nextTier = autoControllerRef.current.evaluate({
          avgFrameRenderMs: avgCpuMs,
          prefersReducedMotion: propsRef.current.prefersReducedMotion,
          lowBattery: lowBatteryRef.current,
          nowMs: now,
        });
        if (nextTier !== propsRef.current.effectiveTier) {
          propsRef.current.onAutoTierChange(nextTier);
        }
      }

      if (perfTelemetryStore.hasSubscribers()) {
        const { state } = computeTarget(now);
        if (perfTelemetryStore.hasDetailedSubscribers()) {
          const perfMem = (
            performance as Performance & { memory?: PerformanceMemoryLike }
          ).memory;
          const heapMiB =
            typeof perfMem?.usedJSHeapSize === "number"
              ? Number((perfMem.usedJSHeapSize / 1048576).toFixed(1))
              : null;
          perfTelemetryStore.publish({
            fps: measuredFps,
            profile: propsRef.current.profile,
            effectiveTier: propsRef.current.effectiveTier,
            renderState: state,
            dpr: Number(gl.getPixelRatio().toFixed(2)),
            rendererKind: "webgl",
            drawCalls: gl.info.render.calls,
            triangles: gl.info.render.triangles,
            geometries: gl.info.memory.geometries,
            textures: gl.info.memory.textures,
            jsHeapMiB: heapMiB,
          });
        } else {
          perfTelemetryStore.publish({
            fps: measuredFps,
            profile: propsRef.current.profile,
            effectiveTier: propsRef.current.effectiveTier,
            renderState: state,
            dpr: Number(gl.getPixelRatio().toFixed(2)),
          });
        }
      }

      frameCountRef.current = 0;
      frameCpuAccumRef.current = 0;
      sampleStartRef.current = now;
    }

    scheduleNextFrame();
  }, 0);

  return null;
}
