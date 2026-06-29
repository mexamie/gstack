import type { DB } from "../db.ts";
import type { Contact, Lead } from "../types.ts";
import { getLead, setStage } from "./leads.ts";

export interface TracedContact {
  type: Contact["type"];
  value: string;
  confidence: number;
}

/**
 * Pluggable skip-trace provider. Swap MockSkipTraceProvider for a real adapter
 * (BatchSkipTracing, TLO, IDI, Skip Genie) by implementing this interface.
 */
export interface SkipTraceProvider {
  readonly name: string;
  trace(lead: Lead): Promise<TracedContact[]>;
}

/** Deterministic fake provider for local dev and tests — no external calls. */
export class MockSkipTraceProvider implements SkipTraceProvider {
  readonly name = "mock";
  async trace(lead: Lead): Promise<TracedContact[]> {
    const seed = [...lead.owner_name].reduce((a, c) => a + c.charCodeAt(0), 0);
    const digits = String(1000000000 + (seed * 7919) % 9000000000);
    const handle = lead.owner_name.toLowerCase().replace(/[^a-z]+/g, ".");
    return [
      { type: "phone_mobile", value: `+1${digits}`, confidence: 0.82 },
      { type: "email", value: `${handle}@example.com`, confidence: 0.61 },
    ];
  }
}

/**
 * Run a skip trace for a lead, persist returned contacts, and advance the lead
 * to `traced`. Returns the inserted contacts.
 */
export async function traceLead(
  db: DB,
  leadId: number,
  provider: SkipTraceProvider,
): Promise<Contact[]> {
  const lead = getLead(db, leadId);
  if (!lead) throw new Error(`Lead ${leadId} not found`);

  const traced = await provider.trace(lead);
  const insert = db.query(
    `INSERT INTO contacts (lead_id, type, value, confidence, source)
     VALUES ($lead_id, $type, $value, $confidence, $source)
     RETURNING *`,
  );
  const contacts: Contact[] = [];
  const tx = db.transaction(() => {
    for (const c of traced) {
      contacts.push(
        insert.get({
          $lead_id: leadId,
          $type: c.type,
          $value: c.value,
          $confidence: c.confidence,
          $source: provider.name,
        }) as Contact,
      );
    }
  });
  tx();

  if (lead.stage === "new" && contacts.length > 0) {
    setStage(db, leadId, "traced");
  }
  return contacts;
}

export function listContacts(db: DB, leadId: number): Contact[] {
  return db
    .query(`SELECT * FROM contacts WHERE lead_id = ? ORDER BY confidence DESC`)
    .all(leadId) as Contact[];
}
