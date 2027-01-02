import type {
  AsciiDensity,
  EffectiveQualityTier,
  MapMode,
  OrbitPreferences,
  PerformanceProfile,
  RenderActivityState,
  VisualStyle,
} from "@/types/orbit";

export interface QualityPresetConfig {
  tier: EffectiveQualityTier;
  interactionFps: number;
  activeAnimFps: number;
  idleAnimFps: number;
  drawerBgFps: number;
  dprBlackHole: number;
  dprOther: number;
  shaderQuality: number;
  skyStarCount: number;
  milkyWayStarCount: number;
  antialias: boolean;
  powerPreference: WebGLPowerPreference;
  ambientAnimation: boolean;
  allowStarPulse: boolean;
  allowAutoOrbit: boolean;
}

export const QUALITY_PRESETS: Record<EffectiveQualityTier, QualityPresetConfig> = {
  "local-ai": {
    tier: "local-ai",
    interactionFps: 28,
    activeAnimFps: 0,
    idleAnimFps: 0,
    drawerBgFps: 0,
    dprBlackHole: 0.75,
    dprOther: 0.85,
    shaderQuality: 0.45,
    skyStarCount: 450,
    milkyWayStarCount: 1100,
    antialias: false,
    powerPreference: "low-power",
    ambientAnimation: false,
    allowStarPulse: false,
    allowAutoOrbit: false,
  },
  eco: {
    tier: "eco",
    interactionFps: 30,
    activeAnimFps: 15,
    idleAnimFps: 10,
    drawerBgFps: 8,
    dprBlackHole: 0.85,
    dprOther: 1.0,
    shaderQuality: 0.55,
    skyStarCount: 900,
    milkyWayStarCount: 2400,
    antialias: false,
    powerPreference: "low-power",
    ambientAnimation: true,
    allowStarPulse: false,
    allowAutoOrbit: false,
  },
  balanced: {
    tier: "balanced",
    interactionFps: 60,
    activeAnimFps: 30,
    idleAnimFps: 12,
    drawerBgFps: 10,
    dprBlackHole: 1.15,
    dprOther: 1.35,
    shaderQuality: 0.82,
    skyStarCount: 2800,
    milkyWayStarCount: 7800,
    antialias: true,
    powerPreference: "default",
    ambientAnimation: true,
    allowStarPulse: true,
    allowAutoOrbit: true,
  },
  performance: {
    tier: "performance",
    interactionFps: 60,
    activeAnimFps: 60,
    idleAnimFps: 20,
    drawerBgFps: 12,
    dprBlackHole: 1.4,
    dprOther: 1.75,
    shaderQuality: 1.0,
    skyStarCount: 4800,
    milkyWayStarCount: 12400,
    antialias: true,
    powerPreference: "high-performance",
    ambientAnimation: true,
    allowStarPulse: true,
    allowAutoOrbit: true,
  },
};

export interface AsciiQualityPreset {
  tier: EffectiveQualityTier;
  interactionFps: number;
  ambientFps: number;
  densityScale: number;
  bloomScale: number;
  bloomBlurPx: number;
  dprCap: number;
  ambientAnimation: boolean;
}

export const ASCII_QUALITY_PRESETS: Record<
  EffectiveQualityTier,
  AsciiQualityPreset
> = {
  "local-ai": {
    tier: "local-ai",
    interactionFps: 24,
    ambientFps: 0,
    densityScale: 0.86,
    bloomScale: 1 / 8,
    bloomBlurPx: 0,
    dprCap: 1.0,
    ambientAnimation: false,
  },
  eco: {
    tier: "eco",
    interactionFps: 28,
    ambientFps: 5,
    densityScale: 0.78,
    bloomScale: 1 / 8,
    bloomBlurPx: 0,
    dprCap: 1.0,
    ambientAnimation: true,
  },
  balanced: {
    tier: "balanced",
    interactionFps: 45,
    ambientFps: 10,
    densityScale: 0.92,
    bloomScale: 1 / 6,
    bloomBlurPx: 6,
    dprCap: 1.5,
    ambientAnimation: true,
  },
  performance: {
    tier: "performance",
    interactionFps: 60,
    ambientFps: 18,
    densityScale: 1.0,
    bloomScale: 1 / 6,
    bloomBlurPx: 7,
    dprCap: 2.0,
    ambientAnimation: true,
  },
};

export function migrateVisualStylePreferences(
  loaded: Partial<OrbitPreferences>
): { visualStyle: VisualStyle; asciiDensity: AsciiDensity } {
  const visualStyle: VisualStyle =
    loaded.visualStyle === "ascii" ? "ascii" : "cinematic";
  const asciiDensity: AsciiDensity =
    loaded.asciiDensity === "low" ||
    loaded.asciiDensity === "medium" ||
    loaded.asciiDensity === "high"
      ? loaded.asciiDensity
      : "medium";
  return { visualStyle, asciiDensity };
}

export function resolveDprForMode(
  config: QualityPresetConfig,
  mapMode: MapMode
): [number, number] {
  const cap = mapMode === "black-hole" ? config.dprBlackHole : config.dprOther;
  return [Math.min(0.75, cap), cap];
}

/**
 * Migrate persisted preferences cleanly so existing `lowPowerMode: true`
 * users automatically land on `"eco"` without losing any saved settings.
 */
export function migratePerformancePreferences(
  loaded: Partial<OrbitPreferences>
): Pick<OrbitPreferences, "performanceProfile" | "lowPowerMode"> {
  if (
    loaded.performanceProfile === "local-ai" ||
    loaded.performanceProfile === "eco" ||
    loaded.performanceProfile === "balanced" ||
    loaded.performanceProfile === "performance" ||
    loaded.performanceProfile === "auto"
  ) {
    return {
      performanceProfile: loaded.performanceProfile,
      lowPowerMode:
        loaded.performanceProfile === "eco" ||
        loaded.performanceProfile === "local-ai",
    };
  }
  if (loaded.lowPowerMode === true) {
    return { performanceProfile: "eco", lowPowerMode: true };
  }
  return { performanceProfile: "balanced", lowPowerMode: false };
}

/**
 * Reconcile incremental preference patches when callers update either
 * `performanceProfile` or legacy `lowPowerMode`.
 */
export function normalizePerformancePatch(
  patch: Partial<OrbitPreferences>
): Partial<OrbitPreferences> {
  if (patch.performanceProfile !== undefined) {
    return {
      ...patch,
      lowPowerMode:
        patch.performanceProfile === "eco" ||
        patch.performanceProfile === "local-ai",
    };
  }
  if (patch.lowPowerMode !== undefined) {
    return {
      ...patch,
      performanceProfile: patch.lowPowerMode ? "eco" : "balanced",
    };
  }
  return patch;
}

export interface AutoTierSignals {
  avgFrameRenderMs: number;
  prefersReducedMotion: boolean;
  lowBattery: boolean;
  nowMs: number;
}

/**
 * Hysteresis + cooldown controller for `"auto"` performance profile.
 * Never oscillates rapidly between tiers.
 */
export class AutoTierController {
  private current: EffectiveQualityTier = "balanced";
  private consecutiveSlowWindows = 0;
  private consecutiveFastWindows = 0;
  private lastChangeMs = 0;
  private readonly downgradeAfterWindows = 3;
  private readonly upgradeCooldownMs = 12_000;
  private readonly upgradeAfterWindows = 6;

  get tier(): EffectiveQualityTier {
    return this.current;
  }

  reset(initial: EffectiveQualityTier = "balanced") {
    this.current = initial;
    this.consecutiveSlowWindows = 0;
    this.consecutiveFastWindows = 0;
    this.lastChangeMs = 0;
  }

  evaluate(signals: AutoTierSignals): EffectiveQualityTier {
    if (signals.prefersReducedMotion || signals.lowBattery) {
      if (this.current !== "eco") {
        this.current = "eco";
        this.lastChangeMs = signals.nowMs;
        this.consecutiveSlowWindows = 0;
        this.consecutiveFastWindows = 0;
      }
      return this.current;
    }

    const slowThreshold = this.current === "performance" ? 14 : 18;
    const fastThreshold = this.current === "eco" ? 7 : 6;

    if (signals.avgFrameRenderMs > slowThreshold) {
      this.consecutiveSlowWindows += 1;
      this.consecutiveFastWindows = 0;
      if (this.consecutiveSlowWindows >= this.downgradeAfterWindows) {
        const next: EffectiveQualityTier =
          this.current === "performance" ? "balanced" : "eco";
        if (next !== this.current) {
          this.current = next;
          this.lastChangeMs = signals.nowMs;
        }
        this.consecutiveSlowWindows = 0;
      }
    } else if (signals.avgFrameRenderMs > 0 && signals.avgFrameRenderMs < fastThreshold) {
      this.consecutiveFastWindows += 1;
      this.consecutiveSlowWindows = 0;
      if (
        this.consecutiveFastWindows >= this.upgradeAfterWindows &&
        signals.nowMs - this.lastChangeMs >= this.upgradeCooldownMs
      ) {
        const next: EffectiveQualityTier =
          this.current === "eco" ? "balanced" : "performance";
        if (next !== this.current) {
          this.current = next;
          this.lastChangeMs = signals.nowMs;
        }
        this.consecutiveFastWindows = 0;
      }
    } else {
      this.consecutiveSlowWindows = Math.max(0, this.consecutiveSlowWindows - 1);
      this.consecutiveFastWindows = Math.max(0, this.consecutiveFastWindows - 1);
    }

    return this.current;
  }
}

export interface PerfTelemetrySnapshot {
  fps: number;
  profile: PerformanceProfile;
  effectiveTier: EffectiveQualityTier;
  renderState: RenderActivityState;
  dpr: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  jsHeapMiB: number | null;
  rendererKind?: "webgl" | "ascii";
  asciiCells?: number;
}

const INITIAL_TELEMETRY: PerfTelemetrySnapshot = {
  fps: 0,
  profile: "balanced",
  effectiveTier: "balanced",
  renderState: "idle",
  dpr: 1,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  jsHeapMiB: null,
};

type Listener = () => void;

/**
 * External telemetry store subscribed via `useSyncExternalStore`.
 * Avoids re-rendering `OrbitProvider` on FPS ticks and incurs zero UI cost
 * when no performance HUD or Customize panel is mounted.
 */
class PerfTelemetryStore {
  private snapshot: PerfTelemetrySnapshot = INITIAL_TELEMETRY;
  private listeners = new Set<Listener>();
  private detailedSubscribers = 0;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  subscribeDetailed = (listener: Listener): (() => void) => {
    this.detailedSubscribers += 1;
    this.listeners.add(listener);
    return () => {
      this.detailedSubscribers = Math.max(0, this.detailedSubscribers - 1);
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PerfTelemetrySnapshot => this.snapshot;

  hasSubscribers(): boolean {
    return this.listeners.size > 0;
  }

  hasDetailedSubscribers(): boolean {
    return this.detailedSubscribers > 0;
  }

  publish(partial: Partial<PerfTelemetrySnapshot>) {
    const prev = this.snapshot;
    let changed = false;
    for (const key of Object.keys(partial) as (keyof PerfTelemetrySnapshot)[]) {
      if (partial[key] !== prev[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.snapshot = { ...prev, ...partial };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const perfTelemetryStore = new PerfTelemetryStore();
