import type { PerformanceProfile } from "@/types/orbit";

export const IDLE_THRESHOLD_MS = 20_000;

export function getPollingIntervalMs(
  profile: PerformanceProfile,
  isActive: boolean
): number {
  if (profile === "local-ai") return isActive ? 5000 : 45_000;
  if (profile === "eco") return isActive ? 4500 : 24_000;
  return isActive ? 3500 : 12_000;
}

export interface AdaptivePollHost {
  now: () => number;
  isHidden: () => boolean;
  isActiveContext: () => boolean;
  getProfile: () => PerformanceProfile;
  setTimer: (fn: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
  runPoll: () => Promise<void>;
}

/**
 * Coordinates adaptive background vault polling without leaking timers when hidden
 * and without leaving a long idle timer (e.g. 45s in Local AI mode) pending after
 * the user resumes activity or opens a note.
 */
export class AdaptiveVaultPoller {
  private stopped = false;
  private polling = false;
  private timerId: number | null = null;
  private scheduledAt = 0;
  private scheduledDelay = 0;
  private readonly host: AdaptivePollHost;
  private lastActivityAt: number;
  private lastPollCompletedAt: number;

  constructor(host: AdaptivePollHost) {
    this.host = host;
    const t = host.now();
    this.lastActivityAt = t;
    this.lastPollCompletedAt = t;
  }

  private currentTargetDelay(): number {
    const now = this.host.now();
    const isActive =
      this.host.isActiveContext() ||
      now - this.lastActivityAt < IDLE_THRESHOLD_MS;
    return getPollingIntervalMs(this.host.getProfile(), isActive);
  }

  private cancelTimer() {
    if (this.timerId !== null) {
      this.host.clearTimer(this.timerId);
      this.timerId = null;
      this.scheduledDelay = 0;
    }
  }

  start() {
    this.scheduleNext();
  }

  stop() {
    this.stopped = true;
    this.cancelTimer();
  }

  scheduleNext(delayOverride?: number) {
    if (this.stopped) return;
    this.cancelTimer();
    if (this.host.isHidden()) return;
    const delay = delayOverride ?? this.currentTargetDelay();
    this.scheduledAt = this.host.now();
    this.scheduledDelay = delay;
    this.timerId = this.host.setTimer(() => {
      this.timerId = null;
      this.scheduledDelay = 0;
      void this.pollNow();
    }, delay);
  }

  /**
   * Called on pointerdown/keydown or when drawer/profile changes.
   * Shortens a pending long idle timer down to the active cadence (or polls immediately
   * if more than one active interval already elapsed since the last poll), without
   * resetting or spamming timers once already on the active cadence.
   */
  notifyActivity(markUserInput = true) {
    if (this.stopped) return;
    const now = this.host.now();
    if (markUserInput) this.lastActivityAt = now;
    if (this.host.isHidden() || this.polling) return;
    const target = this.currentTargetDelay();
    if (this.timerId !== null && this.scheduledDelay > target) {
      const elapsedSinceLastPoll = now - this.lastPollCompletedAt;
      const remaining = Math.max(0, target - elapsedSinceLastPoll);
      if (remaining === 0) {
        this.cancelTimer();
        void this.pollNow();
      } else {
        this.scheduleNext(remaining);
      }
    }
  }

  onVisibilityOrFocusWake() {
    if (this.stopped) return;
    if (this.host.isHidden()) {
      this.cancelTimer();
      return;
    }
    this.lastActivityAt = this.host.now();
    void this.pollNow();
  }

  async pollNow() {
    if (this.stopped) return;
    if (this.host.isHidden()) {
      this.cancelTimer();
      return;
    }
    if (this.polling) return;
    this.cancelTimer();
    this.polling = true;
    try {
      await this.host.runPoll();
    } finally {
      this.polling = false;
      this.lastPollCompletedAt = this.host.now();
      this.scheduleNext();
    }
  }
}
