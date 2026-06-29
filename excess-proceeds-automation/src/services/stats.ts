import type { DB } from "../db.ts";
import type { Lead, Stage } from "../types.ts";
import { STAGES } from "../pipeline.ts";
import { todayISO, daysBetween } from "../util.ts";
import { DEFAULT_FEE_PCT } from "./claims.ts";

export interface PipelineStats {
  byStage: Record<string, number>;
  openLeads: number;
  totalSurplusInPipeline: number;
  projectedFees: number;
  collectedFees: number;
}

/** Snapshot of the pipeline for the dashboard. */
export function pipelineStats(db: DB): PipelineStats {
  const byStage: Record<string, number> = {};
  for (const s of [...STAGES, "dead"]) byStage[s] = 0;
  const rows = db
    .query(`SELECT stage, COUNT(*) AS n FROM leads GROUP BY stage`)
    .all() as { stage: string; n: number }[];
  for (const r of rows) byStage[r.stage] = r.n;

  const openLeads = (db
    .query(`SELECT COUNT(*) AS n FROM leads WHERE stage NOT IN ('dead','paid')`)
    .get() as { n: number }).n;

  const totalSurplus = (db
    .query(
      `SELECT COALESCE(SUM(surplus_amount),0) AS s FROM leads
       WHERE stage NOT IN ('dead','paid')`,
    )
    .get() as { s: number }).s;

  const collected = (db
    .query(`SELECT COALESCE(SUM(fee_amount),0) AS s FROM claims WHERE status='paid'`)
    .get() as { s: number }).s;

  return {
    byStage,
    openLeads,
    totalSurplusInPipeline: Math.round(totalSurplus * 100) / 100,
    projectedFees: Math.round(totalSurplus * DEFAULT_FEE_PCT * 100) / 100,
    collectedFees: Math.round(collected * 100) / 100,
  };
}

export interface DeadlineAlert {
  lead: Lead;
  daysLeft: number;
}

/**
 * Leads whose statutory claim window closes within `withinDays`. These are the
 * ones to escalate — miss the deadline and the surplus escheats to the state.
 */
export function deadlineAlerts(
  db: DB,
  withinDays = 60,
  asOf: string = todayISO(),
): DeadlineAlert[] {
  const leads = db
    .query(
      `SELECT * FROM leads
       WHERE claim_deadline IS NOT NULL
         AND stage NOT IN ('paid','dead')
       ORDER BY claim_deadline ASC`,
    )
    .all() as Lead[];

  return leads
    .map((lead) => ({ lead, daysLeft: daysBetween(asOf, lead.claim_deadline!) }))
    .filter((a) => a.daysLeft <= withinDays);
}
