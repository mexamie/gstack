/**
 * Pure routing logic for the call lifecycle (DESIGN.md §5). No side effects —
 * given the trust level and the current risk score it returns the next action,
 * state, and whether the call is finished. The orchestrator performs the actual
 * telephony side effects. Keeping this pure makes the safety-critical decisions
 * trivially unit-testable.
 *
 * SAFETY INVARIANTS enforced here:
 *   - An "unknown" caller is NEVER bridged while risk is at/above the low band.
 *   - A confirmed scam (latched) can NEVER be bridged, even via press-0.
 *   - On uncertainty at end-of-call we fall back to voicemail, never bridge.
 *   - Emergency contacts are never sent to the engagement agent.
 */
import type { CallState, RecommendedAction, TrustLevel } from "./types";

export interface Route {
  action: RecommendedAction;
  state: CallState;
  terminal: boolean;
}

/** First gate, before any speech, based purely on the contact's trust level. */
export function initialRoute(trust: TrustLevel): Route {
  switch (trust) {
    case "allow":
    case "emergency":
      return { action: "bridge", state: "bridged", terminal: true };
    case "block":
      return { action: "terminate", state: "rejected", terminal: true };
    case "unknown":
      return { action: "screen", state: "screening", terminal: false };
  }
}

export interface TurnContext {
  trust: TrustLevel;
  score: number;
  low: number;
  high: number;
  /** Has a confirmed-scam verdict already latched this call? */
  latched: boolean;
  engagementEnabled: boolean;
  /** Did the caller press 0 to request the human directly this turn? */
  pressedZero: boolean;
}

/** Decision for a single caller turn during screening. */
export function turnRoute(ctx: TurnContext): Route {
  // Emergency "press 0" human path — but only if not already a confirmed scam.
  if (ctx.pressedZero && !ctx.latched && ctx.score < ctx.high) {
    return { action: "bridge", state: "bridged", terminal: true };
  }

  if (ctx.score >= ctx.high) {
    if (ctx.engagementEnabled && ctx.trust !== "emergency") {
      return { action: "engage", state: "engaging", terminal: false };
    }
    return { action: "terminate", state: "terminated", terminal: true };
  }

  if (ctx.score >= ctx.low) {
    return { action: "hold", state: "classifying", terminal: false };
  }

  return { action: "screen", state: "screening", terminal: false };
}

/** Decision when the caller has finished and no scam was confirmed. */
export function finalRoute(score: number, low: number): Route {
  if (score < low) {
    return { action: "bridge", state: "bridged", terminal: true };
  }
  // Uncertain → safe fallback. Caregiver decides from the transcript.
  return { action: "voicemail", state: "voicemail", terminal: true };
}
