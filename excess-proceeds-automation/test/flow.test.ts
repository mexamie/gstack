import { test, expect } from "bun:test";
import { createDb } from "../src/db.ts";
import { upsertCounty } from "../src/services/counties.ts";
import { importCsv } from "../src/services/importer.ts";
import { listLeads, getLead, optOut } from "../src/services/leads.ts";
import { traceLead, MockSkipTraceProvider, listContacts } from "../src/services/skiptrace.ts";
import {
  enrollLead,
  runDueTouches,
  recordResponse,
  listTouches,
  DEFAULT_SEQUENCE,
} from "../src/services/campaigns.ts";
import { markSigned, sendDocuments } from "../src/services/documents.ts";
import { fileClaim, markClaimPaid } from "../src/services/claims.ts";
import { pipelineStats, deadlineAlerts } from "../src/services/stats.ts";
import { addDays, todayISO } from "../src/util.ts";

const tracer = new MockSkipTraceProvider();

function seeded() {
  const db = createDb(":memory:");
  const county = upsertCounty(db, {
    name: "Hillsborough",
    state: "FL",
    type: "tax",
    sale_date: todayISO(),
    claim_deadline_days: 365,
  });
  importCsv(
    db,
    `Owner Name,Property Address,Excess Proceeds
Jane Doe,1 Main St,"$20,000"`,
    { countyId: county.id },
  );
  const lead = listLeads(db)[0];
  return { db, lead };
}

test("full happy path: new -> traced -> outreach -> engaged -> signed -> filed -> paid", async () => {
  const { db, lead } = seeded();
  expect(lead.stage).toBe("new");

  const contacts = await traceLead(db, lead.id, tracer);
  expect(contacts.length).toBe(2);
  expect(getLead(db, lead.id)!.stage).toBe("traced");

  const touches = enrollLead(db, lead.id);
  expect(touches.length).toBe(DEFAULT_SEQUENCE.length);
  expect(getLead(db, lead.id)!.stage).toBe("outreach");

  // Only the day-0 touches are due today.
  const run = await runDueTouches(db);
  expect(run.sent).toBeGreaterThanOrEqual(1);

  recordResponse(db, lead.id);
  expect(getLead(db, lead.id)!.stage).toBe("engaged");
  // Responding cancels remaining scheduled touches.
  const remaining = listTouches(db, lead.id).filter((t) => t.status === "scheduled");
  expect(remaining.length).toBe(0);

  sendDocuments(db, lead.id);
  markSigned(db, lead.id);
  expect(getLead(db, lead.id)!.stage).toBe("signed");

  const claim = fileClaim(db, lead.id, { attorney: "Test LLP" });
  expect(claim.fee_amount).toBe(6000); // 30% of 20,000
  expect(getLead(db, lead.id)!.stage).toBe("filed");

  markClaimPaid(db, lead.id);
  expect(getLead(db, lead.id)!.stage).toBe("paid");

  const stats = pipelineStats(db);
  expect(stats.collectedFees).toBe(6000);
  expect(stats.byStage.paid).toBe(1);
});

test("running touches later in the window sends the whole sequence", async () => {
  const { db, lead } = seeded();
  await traceLead(db, lead.id, tracer);
  enrollLead(db, lead.id);
  // Jump 30 days ahead — all 8 touches are now due.
  const run = await runDueTouches(db, undefined, addDays(todayISO(), 30));
  expect(run.sent).toBe(DEFAULT_SEQUENCE.length);
});

test("opt-out hard-stops outreach and blocks enrollment", async () => {
  const { db, lead } = seeded();
  await traceLead(db, lead.id, tracer);
  enrollLead(db, lead.id);
  optOut(db, lead.id);

  expect(listTouches(db, lead.id).every((t) => t.status !== "scheduled")).toBe(true);
  const run = await runDueTouches(db, undefined, addDays(todayISO(), 30));
  expect(run.sent).toBe(0);
});

test("cannot enroll an opted-out lead", async () => {
  const { db, lead } = seeded();
  await traceLead(db, lead.id, tracer);
  optOut(db, lead.id);
  expect(() => enrollLead(db, lead.id)).toThrow(/opted out/);
});

test("deadline alerts surface leads inside the window", () => {
  const db = createDb(":memory:");
  const county = upsertCounty(db, {
    name: "Tight",
    state: "FL",
    type: "tax",
    sale_date: addDays(todayISO(), -355), // sold ~1yr ago
    claim_deadline_days: 365, // deadline ~10 days out
  });
  importCsv(
    db,
    `Owner Name,Property Address,Excess Proceeds
Soon Expiry,9 Late St,"$15,000"`,
    { countyId: county.id },
  );
  const alerts = deadlineAlerts(db, 60);
  expect(alerts.length).toBe(1);
  expect(alerts[0].daysLeft).toBeLessThanOrEqual(60);
});
