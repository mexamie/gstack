/**
 * Policy configuration. Mirrors the "config, not code" stance in DESIGN.md §8:
 * recording/retention and the engagement agent are jurisdiction-gated and must
 * be enabled deliberately. The defaults here are the safe ones.
 */

export interface RecordingPolicy {
  /** Play an audible "this call may be recorded and screened" disclosure. */
  discloseToCaller: boolean;
  /** Retain audio/transcript at rest (false in jurisdictions that forbid it). */
  retain: boolean;
}

export interface Thresholds {
  /** Below this, the call is treated as likely legitimate. */
  low: number;
  /** At/above this, the call is a confirmed scam and latches. */
  high: number;
  /** Per-turn decay applied to the running peak (hysteresis). */
  decay: number;
}

export interface SentinelConfig {
  jurisdiction: string;
  recording: RecordingPolicy;
  /**
   * Engagement / time-waster agent. DEFAULTS OFF — highest legal exposure
   * (DESIGN.md §7). Must be turned on per-user AND per-jurisdiction.
   */
  engagementEnabled: boolean;
  thresholds: Thresholds;
  /** Max caller turns the engagement agent will sustain before hanging up. */
  maxEngagementTurns: number;
}

/** Safe defaults: disclose, do not engage, retention off until legal sign-off. */
export const defaultConfig: SentinelConfig = {
  jurisdiction: "default",
  recording: { discloseToCaller: true, retain: false },
  engagementEnabled: false,
  thresholds: { low: 0.35, high: 0.7, decay: 0.95 },
  maxEngagementTurns: 8,
};

export function makeConfig(overrides: Partial<SentinelConfig> = {}): SentinelConfig {
  return {
    ...defaultConfig,
    ...overrides,
    recording: { ...defaultConfig.recording, ...overrides.recording },
    thresholds: { ...defaultConfig.thresholds, ...overrides.thresholds },
  };
}
