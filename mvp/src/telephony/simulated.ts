/**
 * Simulated telephony adapter: replays a scripted list of caller turns and
 * records everything Sentinel says, whether the call was bridged, and whether it
 * hung up. This lets the full pipeline run end-to-end with zero network and
 * deterministic, assertable output.
 */
import type { IncomingCall, TelephonyAdapter } from "./adapter";

export interface SimulatedScript {
  callId: string;
  from: string;
  /** The caller's spoken turns, in order. */
  callerTurns: string[];
}

export class SimulatedTelephonyAdapter implements TelephonyAdapter {
  readonly spoken: string[] = [];
  bridged = false;
  hungUp = false;
  private cursor = 0;

  constructor(private readonly script: SimulatedScript) {}

  incoming(): IncomingCall {
    return { callId: this.script.callId, from: this.script.from };
  }

  nextCallerTurn(): string | null {
    if (this.hungUp || this.bridged) return null;
    if (this.cursor >= this.script.callerTurns.length) return null;
    return this.script.callerTurns[this.cursor++] ?? null;
  }

  say(text: string): void {
    this.spoken.push(text);
  }

  bridgeToUser(): void {
    this.bridged = true;
  }

  hangup(): void {
    this.hungUp = true;
  }
}
