import type { DB } from "../db.ts";
import type { DocumentRecord, DocumentType, Lead } from "../types.ts";
import { getLead, setStage } from "./leads.ts";

/**
 * Send the engagement documents (fee agreement + limited POA) for e-signature.
 * Real adapter: DocuSign / Dropbox Sign / Anvil, optionally an online notary.
 * Here we just record that they were sent.
 */
export function sendDocuments(
  db: DB,
  leadId: number,
  types: DocumentType[] = ["fee_agreement", "poa"],
): DocumentRecord[] {
  const lead = getLead(db, leadId);
  if (!lead) throw new Error(`Lead ${leadId} not found`);

  const insert = db.query(
    `INSERT INTO documents (lead_id, type, status, provider_ref, sent_at)
     VALUES ($lead_id, $type, 'sent', $ref, datetime('now'))
     RETURNING *`,
  );
  return types.map(
    (t) =>
      insert.get({
        $lead_id: leadId,
        $type: t,
        $ref: `mock-${t}-${leadId}`,
      }) as DocumentRecord,
  );
}

/**
 * Mark all of a lead's documents signed and advance to `signed`. In production
 * this is driven by the e-sign provider's completion webhook.
 */
export function markSigned(db: DB, leadId: number): Lead {
  db.query(
    `UPDATE documents SET status = 'signed', signed_at = datetime('now')
     WHERE lead_id = ? AND status = 'sent'`,
  ).run(leadId);
  const lead = getLead(db, leadId);
  if (!lead) throw new Error(`Lead ${leadId} not found`);
  if (lead.stage === "engaged") return setStage(db, leadId, "signed");
  return lead;
}

export function listDocuments(db: DB, leadId: number): DocumentRecord[] {
  return db
    .query(`SELECT * FROM documents WHERE lead_id = ? ORDER BY sent_at ASC`)
    .all(leadId) as DocumentRecord[];
}
