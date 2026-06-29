/**
 * Deterministic detection floor (DESIGN.md §6a). High-precision regex signals
 * for the classic fraud tells. This runs INDEPENDENTLY of any LLM, so a novel or
 * jailbroken script that fools the model still trips secrecy + payment heuristics.
 *
 * Each signal contributes its weight via a probabilistic OR
 * (`1 - Π(1 - w)`), so the floor score rises monotonically as more tells appear
 * and is naturally capped below 1.
 */
import type { RiskSignal, ScamType } from "../types";

interface RuleDef {
  id: string;
  label: string;
  weight: number;
  pattern: RegExp;
  /** If this rule fires, it suggests this scam type. */
  scamType?: ScamType;
}

const RULES: RuleDef[] = [
  {
    id: "remote_access",
    label: "Requests remote access to device",
    weight: 0.5,
    pattern:
      /\b(anydesk|teamviewer|remote (access|desktop|control)|install .{0,20}(software|app|program)|let me (connect to|access) your (computer|pc|device))\b/i,
    scamType: "tech_support",
  },
  {
    id: "gift_card",
    label: "Requests payment via gift card",
    weight: 0.55,
    pattern: /\b(gift ?card|google play card|steam card|itunes card|apple card)\b/i,
    scamType: "gift_card_payment",
  },
  {
    id: "crypto_wire",
    label: "Requests irreversible payment (crypto/wire)",
    weight: 0.4,
    pattern: /\b(bitcoin|crypto(currency)?|wire transfer|western union|moneygram)\b/i,
    scamType: "crypto_wire",
  },
  {
    id: "secrecy",
    label: "Demands secrecy / isolation",
    weight: 0.45,
    pattern:
      /\b(don'?t tell (your|anyone|family)|do not tell|keep this (between us|secret|confidential)|don'?t (hang up|call your))\b/i,
  },
  {
    id: "authority_impersonation",
    label: "Impersonates a government authority",
    weight: 0.35,
    pattern:
      /\b(social security (number|administration)|\birs\b|\bhmrc\b|tax (office|department)|medicare|warrant for your arrest|legal action against you)\b/i,
    scamType: "authority_impersonation",
  },
  {
    id: "bank_fraud_team",
    label: "Claims to be the bank fraud team",
    weight: 0.35,
    pattern:
      /\b(fraud (team|department)|your account (has been|is) (compromised|suspended|frozen)|suspicious (activity|transaction|payment))\b/i,
    scamType: "bank_impersonation",
  },
  {
    id: "urgency",
    label: "High-pressure urgency",
    weight: 0.2,
    pattern:
      /\b(immediately|right now|act now|urgent(ly)?|within (the next )?\d+ (minutes|hours)|account will be (closed|suspended|locked))\b/i,
  },
  {
    id: "move_money",
    label: "Instructs victim to move or transfer money",
    weight: 0.5,
    pattern:
      /\b(go to (the bank|your bank app)|transfer (the |your )?(money|funds)|move your (money|funds)|withdraw .{0,20}cash|send .{0,20}(money|payment))\b/i,
    scamType: "bank_impersonation",
  },
  {
    id: "otp_phishing",
    label: "Phishing for an OTP / verification code",
    weight: 0.5,
    pattern:
      /\b(read me the code|one[- ]?time (code|password|pin)|verification code|the code (we|i) (just )?sent|\botp\b|security code)\b/i,
    scamType: "otp_phishing",
  },
  {
    id: "robocall",
    label: "Pre-recorded robocall / prize-bait opener",
    weight: 0.4,
    pattern:
      /\b(you have been selected|exclusive offer|congratulations.{0,25}(won|winner|selected)|press (one|1) (now|to)|claim your prize)\b/i,
    scamType: "robocall_spam",
  },
  {
    id: "grandparent",
    label: "Grandparent / relative-in-distress",
    weight: 0.4,
    pattern:
      /\b(grandma|grandpa|nana|it'?s me.{0,30}(grandson|granddaughter)|i'?m in (jail|trouble|hospital).{0,40}(need|send) money)\b/i,
    scamType: "grandparent_relative",
  },
];

export interface RuleResult {
  score: number;
  signals: RiskSignal[];
  scamType: ScamType;
}

/**
 * Scan the full transcript text (caller turns only should be passed in) and
 * return the floor score, the signals that fired, and the most likely scam type.
 */
export function scanRules(text: string): RuleResult {
  const signals: RiskSignal[] = [];
  const typeWeights = new Map<ScamType, number>();

  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      signals.push({ id: rule.id, label: rule.label, weight: rule.weight });
      if (rule.scamType) {
        typeWeights.set(rule.scamType, (typeWeights.get(rule.scamType) ?? 0) + rule.weight);
      }
    }
  }

  // Probabilistic OR across fired weights.
  const score = 1 - signals.reduce((acc, s) => acc * (1 - s.weight), 1);

  let scamType: ScamType = "unknown";
  let best = 0;
  for (const [type, w] of typeWeights) {
    if (w > best) {
      best = w;
      scamType = type;
    }
  }

  return { score, signals, scamType };
}
