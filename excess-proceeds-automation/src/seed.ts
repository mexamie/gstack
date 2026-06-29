import { createDb } from "./db.ts";
import { upsertCounty } from "./services/counties.ts";
import { importCsv } from "./services/importer.ts";

/** Seed a few counties and a sample surplus list so the dashboard isn't empty. */
const SAMPLE_CSV = `Owner Name,Property Address,APN,Sale Date,Excess Proceeds
John A Smith,123 Oak St Tampa FL,18-29-04-001,2025-09-15,$24500.00
Maria Gonzalez,77 Pine Ave Tampa FL,18-29-04-002,2025-09-15,$11200
Robert Lee,9 Maple Ct Tampa FL,18-29-04-003,2025-09-15,$4200
Acme Holdings LLC,500 Bay Dr Tampa FL,18-29-04-004,2025-09-15,$58000
Linda Park,42 Elm Rd Tampa FL,18-29-04-005,2025-09-15,$13750
,no owner here,18-29-04-006,2025-09-15,$30000
`;

const db = createDb();
const county = upsertCounty(db, {
  name: "Hillsborough",
  state: "FL",
  type: "tax",
  sale_date: "2025-09-15",
  claim_deadline_days: 365,
  notes: "FL tax deed surplus; claim window ~1yr.",
});
upsertCounty(db, {
  name: "Maricopa",
  state: "AZ",
  type: "tax",
  sale_date: "2025-08-01",
  claim_deadline_days: 1095,
});

const result = importCsv(db, SAMPLE_CSV, { countyId: county.id });
console.log("Seeded counties + sample list:", result);
console.log("Run `bun run dev` then open http://localhost:3000");
