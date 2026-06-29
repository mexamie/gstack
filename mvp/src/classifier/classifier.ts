/**
 * Combined classifier (DESIGN.md §6). Fuses the deterministic floor with the
 * (mock) LLM verdict and applies peak-with-decay HYSTERESIS across turns so:
 *   - a late "pivot" ("...now go to your bank app") still trips the alarm, and
 *   - the call state doesn't flap when an innocuous sentence follows a damning one.
 *
 * It is stateful per call: feed it caller utterances one at a time via `update`.
 */
import type { Classification, RecommendedAction, RiskSignal, ScamType } from "../types";
import type { Thresholds } from "../config";
import type { LLMClassifier } from "./llm";
import { scanRules } from "./rules";

export class CallClassifier {
  private callerText = "";
  private runningPeak = 0;
  private latched = false; // once a confirmed scam, never un-confirm

  constructor(
    private readonly llm: LLMClassifier,
    private readonly thresholds: Thresholds,
  ) {}

  /** Incorporate one new caller utterance and return the updated verdict. */
  async update(callerUtterance: string): Promise<Classification> {
    this.callerText = `${this.callerText} ${callerUtterance}`.trim();

    const rules = scanRules(this.callerText);
    const llm = await this.llm.classify(this.callerText);

    // Fuse: probabilistic OR but discount the (fuzzier) LLM contribution.
    const combined = 1 - (1 - rules.score) * (1 - llm.scamProbability * 0.8);

    // Hysteresis: peak-with-decay. The score can rise freely but only decays
    // slowly, so one calm turn can't erase an earlier red flag.
    this.runningPeak = Math.max(combined, this.runningPeak * this.thresholds.decay);

    if (this.runningPeak >= this.thresholds.high) this.latched = true;
    const score = this.latched ? Math.max(this.runningPeak, this.thresholds.high) : this.runningPeak;

    const scamType: ScamType =
      rules.scamType !== "unknown" ? rules.scamType : llm.scamType;

    const signals: RiskSignal[] = rules.signals;
    const rationale = `rules=${rules.score.toFixed(2)} (${
      signals.map((s) => s.id).join(",") || "none"
    }); llm=${llm.scamProbability.toFixed(2)} (${llm.rationale})`;

    return {
      scamProbability: round2(score),
      scamType,
      signals,
      recommendedAction: this.actionFor(score),
      rationale,
    };
  }

  private actionFor(score: number): RecommendedAction {
    if (score >= this.thresholds.high) return "terminate"; // orchestrator may upgrade to "engage"
    if (score >= this.thresholds.low) return "hold";
    return "screen";
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
