/**
 * Call orchestrator: drives one inbound call through screen → classify → route,
 * performing the telephony side effects via the adapter and notifying the
 * caregiver. All the safety-critical *decisions* live in state-machine.ts and
 * classifier.ts; this module is the glue that sequences them.
 *
 * Fail-safe stance (DESIGN.md §5): the only path that reaches the protected user
 * is an explicit `bridge`. Anything ambiguous ends in voicemail. A thrown error
 * is caught and downgraded to voicemail — never an auto-bridge.
 */
import type {
  CallRecord,
  Classification,
  Notification,
  Utterance,
} from "./types";
import type { SentinelConfig } from "./config";
import type { ContactBook } from "./contacts";
import type { Notifier } from "./notifier";
import type { TelephonyAdapter } from "./telephony/adapter";
import { CallClassifier } from "./classifier/classifier";
import type { LLMClassifier } from "./classifier/llm";
import { finalRoute, initialRoute, turnRoute } from "./state-machine";

export interface OrchestratorDeps {
  config: SentinelConfig;
  contacts: ContactBook;
  notifier: Notifier;
  llm: LLMClassifier;
}

const SCREENING_FOLLOWUPS = [
  "I see. And could you tell me which company you're calling from?",
  "Right. What is this regarding, exactly?",
  "Mm-hmm. Could you confirm what you need from them today?",
];

const PERSONA_LINES = [
  "Oh dear, hold on, let me just get my glasses... now what were you saying?",
  "Sorry love, which bank did you say you were from again?",
  "I don't really understand all this computer business. Can you say it slowly?",
  "Now where did I put that card... it's here somewhere, just a minute...",
  "My grandson usually helps me with these things. Should I call him?",
  "Could you spell that out for me? My hearing isn't what it used to be.",
  "Oh my, this is all very confusing. Start from the beginning?",
  "Hang on, the kettle's going. Don't go anywhere now...",
];

const DISCLOSURE =
  "Hello, this is an automated screening service. This call may be recorded and screened.";
const GREETING =
  "May I ask who's calling, and what it's regarding?";
const POLITE_TERMINATE =
  "I'm sorry, I'm not able to help with that. Goodbye.";
const VOICEMAIL_PROMPT =
  "I'll take a message and have someone call you back. Please leave your name and number after the tone.";
const ENGAGE_GOODBYE = "Oh, someone's at the door. I have to go now. Goodbye!";

export async function handleCall(
  adapter: TelephonyAdapter,
  deps: OrchestratorDeps,
): Promise<CallRecord> {
  const { config, contacts, notifier } = deps;
  const { callId, from } = adapter.incoming();
  const trust = contacts.trustOf(from);
  const label = contacts.labelOf(from);

  const transcript: Utterance[] = [];
  const notifications: Notification[] = [];
  let ts = 0;

  const say = (text: string) => {
    adapter.say(text);
    transcript.push({ ts: ts++, speaker: "agent", text });
  };
  const hearCaller = (text: string) =>
    transcript.push({ ts: ts++, speaker: "caller", text });
  const system = (text: string) =>
    transcript.push({ ts: ts++, speaker: "system", text });
  const notify = (severity: Notification["severity"], message: string) => {
    const n: Notification = { ts: ts++, severity, callId, message };
    notifications.push(n);
    notifier.send(n);
  };

  let classification: Classification = {
    scamProbability: 0,
    scamType: "unknown",
    signals: [],
    recommendedAction: "screen",
    rationale: "no caller speech yet",
  };

  const finish = (
    finalState: CallRecord["finalState"],
    actionTaken: CallRecord["actionTaken"],
    engaged: boolean,
    reachedUser: boolean,
    disclosed: boolean,
  ): CallRecord => ({
    callId,
    from,
    trust,
    finalState,
    classification,
    actionTaken,
    transcript,
    notifications,
    engaged,
    disclosed,
    retained: config.recording.retain,
    reachedUser,
  });

  try {
    // ── Gate 1: trust level, before any speech ──────────────────────────────
    const gate = initialRoute(trust);
    if (gate.terminal) {
      if (gate.action === "bridge") {
        adapter.bridgeToUser();
        notify("info", `Call from ${label} connected.`);
        return finish("bridged", "bridge", false, true, false);
      }
      // blocked
      adapter.hangup();
      notify("info", `Blocked caller ${from} rejected.`);
      return finish("rejected", "terminate", false, false, false);
    }

    // ── Gate 2: screen the unknown caller ───────────────────────────────────
    let disclosed = false;
    if (config.recording.discloseToCaller) {
      say(DISCLOSURE);
      disclosed = true;
    }
    say(GREETING);

    const classifier = new CallClassifier(deps.llm, config.thresholds);
    let mode: "screen" | "engage" = "screen";
    let engageTurns = 0;
    let latched = false;
    let notifiedHold = false;
    let followupIdx = 0;

    let turn: string | null;
    while ((turn = adapter.nextCallerTurn()) !== null) {
      hearCaller(turn);

      // Engagement mode: stall with persona lines until the cap, then hang up.
      if (mode === "engage") {
        if (engageTurns >= config.maxEngagementTurns) {
          say(ENGAGE_GOODBYE);
          adapter.hangup();
          return finish("engaging", "engage", true, false, disclosed);
        }
        say(PERSONA_LINES[engageTurns % PERSONA_LINES.length]!);
        engageTurns++;
        continue;
      }

      const pressedZero = isPressZero(turn);
      classification = await classifier.update(turn);
      latched = latched || classification.scamProbability >= config.thresholds.high;

      const route = turnRoute({
        trust,
        score: classification.scamProbability,
        low: config.thresholds.low,
        high: config.thresholds.high,
        latched,
        engagementEnabled: config.engagementEnabled,
        pressedZero,
      });

      switch (route.action) {
        case "bridge": // emergency press-0 path
          system(`Caller pressed 0 — emergency human path (risk ${classification.scamProbability}).`);
          adapter.bridgeToUser();
          notify("info", `${label} requested a person directly and was connected.`);
          return finish("bridged", "bridge", false, true, disclosed);

        case "engage":
          mode = "engage";
          notify(
            "critical",
            `Confirmed ${classification.scamType} scam from ${from}. Protected user shielded; engaging to waste time.`,
          );
          say(PERSONA_LINES[0]!);
          engageTurns = 1;
          continue;

        case "terminate":
          notify(
            "critical",
            `Confirmed ${classification.scamType} scam from ${from}. Call terminated; protected user shielded.`,
          );
          say(POLITE_TERMINATE);
          adapter.hangup();
          return finish("terminated", "terminate", false, false, disclosed);

        case "hold":
          if (!notifiedHold) {
            notify(
              "warning",
              `Suspicious call from ${from} (risk ${classification.scamProbability}) — held for review.`,
            );
            notifiedHold = true;
          }
          say(SCREENING_FOLLOWUPS[followupIdx++ % SCREENING_FOLLOWUPS.length]!);
          continue;

        case "screen":
        default:
          say(SCREENING_FOLLOWUPS[followupIdx++ % SCREENING_FOLLOWUPS.length]!);
          continue;
      }
    }

    // ── Caller finished without a confirmed scam ────────────────────────────
    if (mode === "engage") {
      // Scammer hung up on us first — still a win.
      adapter.hangup();
      return finish("engaging", "engage", true, false, disclosed);
    }

    const final = finalRoute(classification.scamProbability, config.thresholds.low);
    if (final.action === "bridge") {
      adapter.bridgeToUser();
      notify("info", `Screened call from ${from} looks legitimate — connected.`);
      return finish("bridged", "bridge", false, true, disclosed);
    }
    // voicemail fallback
    say(VOICEMAIL_PROMPT);
    adapter.hangup();
    notify("warning", `Call from ${from} was inconclusive — sent to voicemail for review.`);
    return finish("voicemail", "voicemail", false, false, disclosed);
  } catch (err) {
    // Fail safe: never auto-bridge on error. Drop to voicemail.
    system(`Error during screening: ${(err as Error).message}. Failing safe to voicemail.`);
    adapter.hangup();
    notify("warning", `Screening error on call from ${from} — failed safe to voicemail.`);
    return finish("voicemail", "voicemail", false, false, false);
  }
}

/** Detect a DTMF "0" press (modelled as a literal turn token in the MVP). */
function isPressZero(turn: string): boolean {
  return /^\s*(<0>|0|press(es)? 0)\s*$/i.test(turn);
}
