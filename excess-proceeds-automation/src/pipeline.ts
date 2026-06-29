import type { Stage } from "./types.ts";

/** Forward order of the recovery pipeline. `dead` is reachable from anywhere. */
export const STAGES: Stage[] = [
  "new",
  "traced",
  "outreach",
  "engaged",
  "signed",
  "filed",
  "paid",
];

/** Allowed transitions. A lead can always be marked `dead`. */
const TRANSITIONS: Record<Stage, Stage[]> = {
  new: ["traced", "dead"],
  traced: ["outreach", "dead"],
  outreach: ["engaged", "dead"],
  engaged: ["signed", "dead"],
  signed: ["filed", "dead"],
  filed: ["paid", "dead"],
  paid: [],
  dead: [],
};

export function canTransition(from: Stage, to: Stage): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/** Throws if the transition is not allowed. Keeps the pipeline honest. */
export function assertTransition(from: Stage, to: Stage): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal stage transition: ${from} -> ${to}`);
  }
}

/** A human-friendly label per stage for dashboards. */
export const STAGE_LABELS: Record<Stage, string> = {
  new: "Discovered",
  traced: "Skip Traced",
  outreach: "Outreach (4-week drip)",
  engaged: "Engaged",
  signed: "Signed",
  filed: "Claim Filed",
  paid: "Paid",
  dead: "Dead",
};
