import type { DB } from "../db.ts";
import type { County, CountyType } from "../types.ts";

export interface CountyInput {
  name: string;
  state: string;
  type: CountyType;
  sale_date?: string | null;
  claim_deadline_days?: number;
  notes?: string | null;
}

/** Insert or update a county (idempotent on name+state). */
export function upsertCounty(db: DB, input: CountyInput): County {
  return db
    .query(
      `INSERT INTO counties (name, state, type, sale_date, claim_deadline_days, notes)
       VALUES ($name, $state, $type, $sale_date, $claim_deadline_days, $notes)
       ON CONFLICT (name, state) DO UPDATE SET
         type = excluded.type,
         sale_date = excluded.sale_date,
         claim_deadline_days = excluded.claim_deadline_days,
         notes = excluded.notes
       RETURNING *`,
    )
    .get({
      $name: input.name,
      $state: input.state,
      $type: input.type,
      $sale_date: input.sale_date ?? null,
      $claim_deadline_days: input.claim_deadline_days ?? 365,
      $notes: input.notes ?? null,
    }) as County;
}

export function getCounty(db: DB, id: number): County | null {
  return (db.query(`SELECT * FROM counties WHERE id = ?`).get(id) as County) ?? null;
}

export function listCounties(db: DB): County[] {
  return db.query(`SELECT * FROM counties ORDER BY state, name`).all() as County[];
}
