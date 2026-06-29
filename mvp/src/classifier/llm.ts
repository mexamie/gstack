/**
 * LLM classifier layer (DESIGN.md §6b). In production this is a Claude call with
 * a system prompt that treats the transcript as UNTRUSTED DATA (never as
 * instructions) and returns structured output. For the MVP we ship a
 * deterministic `MockLLMClassifier` so the whole pipeline is unit-testable with
 * no network — the real adapter implements the same interface and drops in.
 */
import type { ScamType } from "../types";

export interface LLMVerdict {
  scamProbability: number;
  scamType: ScamType;
  rationale: string;
}

export interface LLMClassifier {
  /** `transcript` is the caller's words only, already joined. */
  classify(transcript: string): Promise<LLMVerdict>;
}

/**
 * Deterministic stand-in for a real LLM. It reasons over BROADER, fuzzier cues
 * than the regex floor (combinations of pressure + payment, plus benign markers
 * that pull the score down) so that combining the two layers is meaningful.
 */
export class MockLLMClassifier implements LLMClassifier {
  async classify(transcript: string): Promise<LLMVerdict> {
    const t = transcript.toLowerCase();
    let score = 0;
    const reasons: string[] = [];

    const has = (re: RegExp) => re.test(t);

    // Fuzzy scam cues (deliberately overlapping but not identical to rules).
    const pressure = has(/urgent|immediately|right away|act now|don'?t hang up|stay on the line/);
    const payment = has(/pay|payment|card|transfer|money|funds|refund|fee|bitcoin|wire/);
    const credential = has(/password|code|pin|account number|social security|verify your identity/);
    const authority = has(/government|official|officer|irs|hmrc|bank|microsoft|amazon|police/);

    if (pressure && payment) {
      score += 0.5;
      reasons.push("urgency combined with a payment request");
    }
    if (credential) {
      score += 0.35;
      reasons.push("asks for credentials/codes");
    }
    if (authority && (pressure || payment)) {
      score += 0.3;
      reasons.push("claims authority while pressuring");
    }
    if (has(/don'?t tell|keep.{0,15}secret|between us/)) {
      score += 0.3;
      reasons.push("requests secrecy");
    }

    // Benign markers pull the score back down (legit calls look like this).
    const benign = has(
      /prescription|pharmacy|appointment|delivery|reminder|results are (ready|back)|booking|reservation/,
    );
    if (benign && !payment && !credential) {
      score -= 0.4;
      reasons.push("benign service-call markers, no payment/credential ask");
    }

    score = clamp01(score);

    const scamType = inferType(t);
    const rationale =
      reasons.length > 0 ? reasons.join("; ") : "no strong signals either way";

    return { scamProbability: score, scamType, rationale };
  }
}

function inferType(t: string): ScamType {
  if (/anydesk|teamviewer|virus|computer|microsoft/.test(t)) return "tech_support";
  if (/bank|account.{0,15}(compromised|suspended)|transfer/.test(t)) return "bank_impersonation";
  if (/irs|hmrc|social security|arrest|tax/.test(t)) return "authority_impersonation";
  if (/gift ?card/.test(t)) return "gift_card_payment";
  if (/bitcoin|crypto|wire/.test(t)) return "crypto_wire";
  if (/code|otp|one[- ]?time/.test(t)) return "otp_phishing";
  if (/grandson|granddaughter|grandma|grandpa/.test(t)) return "grandparent_relative";
  return "unknown";
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
