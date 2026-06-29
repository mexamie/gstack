import type { DB } from "../db.ts";
import type { Lead, Stage } from "../types.ts";
import { assertTransition } from "../pipeline.ts";

export function getLead(db: DB, id: number): Lead | null {
  return (db.query(`SELECT * FROM leads WHERE id = ?`).get(id) as Lead) ?? null;
}

export interface LeadFilter {
  stage?: Stage;
  countyId?: number;
  minSurplus?: number;
}

export function listLeads(db: DB, filter: LeadFilter = {}): Lead[] {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  if (filter.stage) {
    where.push("stage = $stage");
    params.$stage = filter.stage;
  }
  if (filter.countyId) {
    where.push("county_id = $countyId");
    params.$countyId = filter.countyId;
  }
  if (filter.minSurplus != null) {
    where.push("surplus_amount >= $minSurplus");
    params.$minSurplus = filter.minSurplus;
  }
  const sql =
    `SELECT * FROM leads` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    ` ORDER BY claim_deadline IS NULL, claim_deadline ASC, surplus_amount DESC`;
  return db.query(sql).all(params) as Lead[];
}

/** Move a lead to a new stage, enforcing the state machine. */
export function setStage(db: DB, id: number, to: Stage, deadReason?: string): Lead {
  const lead = getLead(db, id);
  if (!lead) throw new Error(`Lead ${id} not found`);
  assertTransition(lead.stage as Stage, to);
  return db
    .query(
      `UPDATE leads
       SET stage = $to,
           dead_reason = $reason,
           updated_at = datetime('now')
       WHERE id = $id
       RETURNING *`,
    )
    .get({
      $to: to,
      $reason: to === "dead" ? (deadReason ?? "unspecified") : null,
      $id: id,
    }) as Lead;
}

/** Flag a lead as opted-out. Hard-stops outreach and cancels scheduled touches. */
export function optOut(db: DB, id: number): Lead {
  db.query(
    `UPDATE touches SET status = 'skipped'
     WHERE lead_id = ? AND status = 'scheduled'`,
  ).run(id);
  const lead = db
    .query(
      `UPDATE leads SET opt_out = 1, updated_at = datetime('now')
       WHERE id = ? RETURNING *`,
    )
    .get(id) as Lead | null;
  if (!lead) throw new Error(`Lead ${id} not found`);
  return lead;
}
