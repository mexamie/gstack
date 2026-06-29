import type { DB } from "../db.ts";
import type { Claim, Lead } from "../types.ts";
import { getLead, setStage } from "./leads.ts";
import { todayISO, addDays } from "../util.ts";

/** Default contingency fee charged on recovered surplus. */
export const DEFAULT_FEE_PCT = 0.3;
/** Typical disbursement lag after a claim is filed (~2-3 months). */
export const DEFAULT_PAYOUT_DAYS = 75;

export interface FileClaimInput {
  attorney: string;
  feePct?: number;
  expectedPayoutDays?: number;
  filedOn?: string;
}

/**
 * Hand a signed lead to the filing attorney and open a claim record. Advances
 * the lead to `filed` and projects an expected payout date.
 */
export function fileClaim(db: DB, leadId: number, input: FileClaimInput): Claim {
  const lead = getLead(db, leadId);
  if (!lead) throw new Error(`Lead ${leadId} not found`);

  const filedOn = input.filedOn ?? todayISO();
  const feePct = input.feePct ?? DEFAULT_FEE_PCT;
  const feeAmount = Math.round(lead.surplus_amount * feePct * 100) / 100;
  const expected = addDays(filedOn, input.expectedPayoutDays ?? DEFAULT_PAYOUT_DAYS);

  const claim = db
    .query(
      `INSERT INTO claims
         (lead_id, attorney, filed_at, expected_payout_date, surplus_amount, fee_pct, fee_amount, status)
       VALUES ($lead_id, $attorney, $filed_at, $expected, $surplus, $fee_pct, $fee_amount, 'filed')
       RETURNING *`,
    )
    .get({
      $lead_id: leadId,
      $attorney: input.attorney,
      $filed_at: filedOn,
      $expected: expected,
      $surplus: lead.surplus_amount,
      $fee_pct: feePct,
      $fee_amount: feeAmount,
    }) as Claim;

  if (lead.stage === "signed") setStage(db, leadId, "filed");
  return claim;
}

/** Record the disbursement — money in. Advances the lead to `paid`. */
export function markClaimPaid(db: DB, leadId: number, paidOn?: string): { claim: Claim; lead: Lead } {
  const paidAt = paidOn ?? todayISO();
  const claim = db
    .query(
      `UPDATE claims SET status = 'paid', paid_at = $paid
       WHERE lead_id = $lead_id RETURNING *`,
    )
    .get({ $paid: paidAt, $lead_id: leadId }) as Claim | null;
  if (!claim) throw new Error(`No claim for lead ${leadId}`);

  const lead = getLead(db, leadId)!;
  const updated = lead.stage === "filed" ? setStage(db, leadId, "paid") : lead;
  return { claim, lead: updated };
}

export function getClaim(db: DB, leadId: number): Claim | null {
  return (db.query(`SELECT * FROM claims WHERE lead_id = ?`).get(leadId) as Claim) ?? null;
}
