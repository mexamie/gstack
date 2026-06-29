/**
 * Core domain types for the Sentinel scam-call interceptor MVP.
 *
 * These model a single inbound call: who is speaking, the rolling transcript,
 * the classifier's verdict, and the lifecycle state. Everything downstream
 * (state machine, orchestrator, telephony adapter) is built on these.
 */

/** Who produced an utterance during the call. */
export type Speaker = "caller" | "agent" | "user" | "system";

/** A single line of the call transcript. `ts` is a logical turn index, not wall-clock. */
export interface Utterance {
  ts: number;
  speaker: Speaker;
  text: string;
}

/**
 * Trust level for a calling number, resolved from the contact book.
 * `emergency` is a special allow that additionally forbids ever engaging
 * the time-waster agent (so urgent legitimate callers are never trapped).
 */
export type TrustLevel = "allow" | "block" | "unknown" | "emergency";

/** Canonical scam-type taxonomy (mirrors DESIGN.md §6). */
export type ScamType =
  | "tech_support"
  | "bank_impersonation"
  | "authority_impersonation"
  | "grandparent_relative"
  | "refund_overpayment"
  | "otp_phishing"
  | "gift_card_payment"
  | "crypto_wire"
  | "robocall_spam"
  | "unknown";

/** A single detection signal that fired, with its weight and human-readable label. */
export interface RiskSignal {
  id: string;
  label: string;
  weight: number;
}

/**
 * The recommended routing action for the current call state. The orchestrator
 * maps these onto state transitions; "voicemail" and "hold" are the safe
 * middle grounds, "bridge" is the only action that reaches the human.
 */
export type RecommendedAction =
  | "bridge" // safe — connect the protected user
  | "screen" // keep asking screening questions
  | "hold" // uncertain — park the call, ask caregiver to decide
  | "voicemail" // send to screening voicemail (safe fallback)
  | "engage" // confirmed scam + engagement enabled → time-waster agent
  | "terminate"; // confirmed scam, engagement off → hang up politely

/** The classifier's verdict for the call so far. */
export interface Classification {
  /** Running, hysteresis-smoothed risk score in [0,1]. */
  scamProbability: number;
  scamType: ScamType;
  signals: RiskSignal[];
  recommendedAction: RecommendedAction;
  rationale: string;
}

/** Lifecycle states for a call (mirrors DESIGN.md §5). */
export type CallState =
  | "incoming"
  | "screening"
  | "classifying"
  | "bridged"
  | "held"
  | "engaging"
  | "voicemail"
  | "terminated"
  | "rejected";

/** A caregiver notification emitted during a call. */
export interface Notification {
  ts: number;
  severity: "info" | "warning" | "critical";
  callId: string;
  message: string;
}

/** The persisted outcome of a screened call. */
export interface CallRecord {
  callId: string;
  from: string;
  trust: TrustLevel;
  finalState: CallState;
  classification: Classification;
  actionTaken: RecommendedAction;
  transcript: Utterance[];
  notifications: Notification[];
  engaged: boolean;
  /** Whether a recording/screening disclosure was played to the caller. */
  disclosed: boolean;
  /** Whether audio/transcript is retained under the active jurisdiction policy. */
  retained: boolean;
  reachedUser: boolean;
}
