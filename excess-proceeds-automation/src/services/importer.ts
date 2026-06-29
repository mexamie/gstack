import type { DB } from "../db.ts";
import type { Lead } from "../types.ts";
import { getCounty } from "./counties.ts";
import { addDays, isValidISODate } from "../util.ts";

/** Default minimum surplus to bother pursuing (the class rule of thumb: $10K). */
export const DEFAULT_MIN_SURPLUS = 10_000;

export interface ImportOptions {
  countyId: number;
  minSurplus?: number;
}

export interface ImportResult {
  imported: number;
  skippedLowSurplus: number;
  skippedDuplicate: number;
  skippedInvalid: number;
  leads: Lead[];
}

/** Normalize a header into a canonical key. */
function norm(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

const COLUMN_ALIASES: Record<string, string> = {
  owner: "owner_name",
  owner_name: "owner_name",
  name: "owner_name",
  previous_owner: "owner_name",
  property: "property_address",
  property_address: "property_address",
  address: "property_address",
  situs: "property_address",
  parcel: "parcel_id",
  parcel_id: "parcel_id",
  apn: "parcel_id",
  sale_date: "sale_date",
  auction_date: "sale_date",
  surplus: "surplus_amount",
  surplus_amount: "surplus_amount",
  excess: "surplus_amount",
  excess_proceeds: "surplus_amount",
  overage: "surplus_amount",
  amount: "surplus_amount",
};

/** Minimal CSV parser supporting quoted fields and commas inside quotes. */
export function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some((v) => v.trim() !== "")) rows.push(row);
  }
  if (rows.length === 0) return [];

  const headers = rows[0].map((h) => COLUMN_ALIASES[norm(h)] ?? norm(h));
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => (obj[h] = (r[idx] ?? "").trim()));
    return obj;
  });
}

/** Parse a currency-ish string like "$12,500.00" into a number. */
export function parseAmount(s: string): number {
  const n = Number(s.replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Ingest a county surplus list. Filters out sub-threshold rows, dedupes against
 * existing leads (county + owner + address), and computes each claim deadline
 * from the county's statutory window.
 */
export function importCsv(db: DB, csv: string, opts: ImportOptions): ImportResult {
  const county = getCounty(db, opts.countyId);
  if (!county) throw new Error(`County ${opts.countyId} not found`);
  const minSurplus = opts.minSurplus ?? DEFAULT_MIN_SURPLUS;

  const rows = parseCSV(csv);
  const result: ImportResult = {
    imported: 0,
    skippedLowSurplus: 0,
    skippedDuplicate: 0,
    skippedInvalid: 0,
    leads: [],
  };

  const insert = db.query(
    `INSERT INTO leads
       (county_id, owner_name, property_address, parcel_id, sale_date, surplus_amount, claim_deadline, stage)
     VALUES ($county_id, $owner, $address, $parcel, $sale_date, $surplus, $deadline, 'new')
     RETURNING *`,
  );

  const insertMany = db.transaction((records: Record<string, string>[]) => {
    for (const rec of records) {
      const owner = (rec.owner_name ?? "").trim();
      const address = (rec.property_address ?? "").trim();
      if (!owner || !address) {
        result.skippedInvalid++;
        continue;
      }
      const surplus = parseAmount(rec.surplus_amount ?? "");
      if (surplus < minSurplus) {
        result.skippedLowSurplus++;
        continue;
      }
      const saleDate = isValidISODate(rec.sale_date)
        ? rec.sale_date
        : county.sale_date;
      const deadline =
        saleDate && county.claim_deadline_days
          ? addDays(saleDate, county.claim_deadline_days)
          : null;

      try {
        const lead = insert.get({
          $county_id: county.id,
          $owner: owner,
          $address: address,
          $parcel: rec.parcel_id || null,
          $sale_date: saleDate,
          $surplus: surplus,
          $deadline: deadline,
        }) as Lead;
        result.leads.push(lead);
        result.imported++;
      } catch (e) {
        // UNIQUE violation => duplicate lead already in the pipeline.
        if (String(e).includes("UNIQUE")) result.skippedDuplicate++;
        else throw e;
      }
    }
  });

  insertMany(rows);
  return result;
}
