/**
 * Telephony adapter boundary. The orchestrator talks only to this interface, so
 * the simulated adapter (scripted transcripts) and a future Twilio/SIP adapter
 * are interchangeable (DESIGN.md §9).
 */

export interface IncomingCall {
  callId: string;
  from: string;
}

export interface TelephonyAdapter {
  /** Caller metadata for the active call. */
  incoming(): IncomingCall;
  /**
   * Pull the caller's next spoken turn, or `null` when the caller has hung up /
   * the script is exhausted.
   */
  nextCallerTurn(): string | null;
  /** Speak a line to the caller (TTS). Recorded for inspection. */
  say(text: string): void;
  /** Connect the caller through to the protected user. */
  bridgeToUser(): void;
  /** End the call. */
  hangup(): void;
}
