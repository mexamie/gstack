import { test, expect } from "bun:test";
import { createDb } from "../src/db.ts";
import { upsertCounty } from "../src/services/counties.ts";
import { importCsv, parseCSV, parseAmount } from "../src/services/importer.ts";
import { listLeads } from "../src/services/leads.ts";

function setup() {
  const db = createDb(":memory:");
  const county = upsertCounty(db, {
    name: "Hillsborough",
    state: "FL",
    type: "tax",
    sale_date: "2025-09-15",
    claim_deadline_days: 365,
  });
  return { db, county };
}

const CSV = `Owner Name,Property Address,APN,Sale Date,Excess Proceeds
John Smith,123 Oak St,P1,2025-09-15,"$24,500.00"
Maria Gonzalez,77 Pine Ave,P2,2025-09-15,"$11,200"
Robert Lee,9 Maple Ct,P3,2025-09-15,"$4,200"
,no owner,P4,2025-09-15,"$30,000"
`;

test("parseAmount strips currency formatting", () => {
  expect(parseAmount("$24,500.00")).toBe(24500);
  expect(parseAmount("11,200")).toBe(11200);
  expect(parseAmount("n/a")).toBe(0);
});

test("parseCSV handles quoted commas and aliases headers", () => {
  const rows = parseCSV(CSV);
  expect(rows.length).toBe(4);
  expect(rows[0].owner_name).toBe("John Smith");
  expect(rows[0].surplus_amount).toBe("$24,500.00");
  expect(rows[0].parcel_id).toBe("P1");
});

test("import filters sub-threshold, invalid, and computes deadlines", () => {
  const { db, county } = setup();
  const res = importCsv(db, CSV, { countyId: county.id });
  expect(res.imported).toBe(2); // Smith + Gonzalez
  expect(res.skippedLowSurplus).toBe(1); // Lee $4,200
  expect(res.skippedInvalid).toBe(1); // missing owner

  const leads = listLeads(db, {});
  const smith = leads.find((l) => l.owner_name === "John Smith")!;
  expect(smith.surplus_amount).toBe(24500);
  expect(smith.claim_deadline).toBe("2026-09-15"); // sale + 365d
  expect(smith.stage).toBe("new");
});

test("re-importing the same list dedupes", () => {
  const { db, county } = setup();
  importCsv(db, CSV, { countyId: county.id });
  const res2 = importCsv(db, CSV, { countyId: county.id });
  expect(res2.imported).toBe(0);
  expect(res2.skippedDuplicate).toBe(2);
});

test("custom minSurplus threshold is honored", () => {
  const { db, county } = setup();
  const res = importCsv(db, CSV, { countyId: county.id, minSurplus: 20_000 });
  expect(res.imported).toBe(1); // only Smith @ 24,500
  expect(res.skippedLowSurplus).toBe(2);
});
