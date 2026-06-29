// Domain types for the excess-proceeds recovery pipeline.

/** Where a lead sits in the recovery pipeline. Order matters: see pipeline.ts. */
export type Stage =
  | "new" // discovered from a county surplus list
  | "traced" // skip trace returned contact info
  | "outreach" // enrolled in the 4-week drip
  | "engaged" // owner responded / showed interest
  | "signed" // fee agreement + POA executed
  | "filed" // attorney filed the claim
  | "paid" // check received, fee collected
  | "dead"; // unreachable / declined / already claimed

export type CountyType = "tax" | "mortgage";

export interface County {
  id: number;
  name: string;
  state: string;
  type: CountyType;
  /** Most recent / upcoming sale date (ISO yyyy-mm-dd). */
  sale_date: string | null;
  /** Days after the sale that the surplus claim window stays open (statute of limitations). */
  claim_deadline_days: number;
  notes: string | null;
}

export interface Lead {
  id: number;
  county_id: number;
  owner_name: string;
  property_address: string;
  parcel_id: string | null;
  sale_date: string | null;
  surplus_amount: number;
  /** Computed at import: sale_date + county.claim_deadline_days (ISO yyyy-mm-dd). */
  claim_deadline: string | null;
  stage: Stage;
  dead_reason: string | null;
  /** 1 = owner opted out; hard-stops all outreach. */
  opt_out: number;
  created_at: string;
  updated_at: string;
}

export type ContactType =
  | "phone_mobile"
  | "phone_landline"
  | "email"
  | "address";

export interface Contact {
  id: number;
  lead_id: number;
  type: ContactType;
  value: string;
  /** 0..1 confidence score from the skip-trace provider. */
  confidence: number;
  source: string;
  created_at: string;
}

export type Channel = "mail" | "voicemail" | "sms" | "email" | "call";
export type TouchStatus = "scheduled" | "sent" | "failed" | "skipped";

export interface Touch {
  id: number;
  lead_id: number;
  step_no: number;
  week: number;
  channel: Channel;
  status: TouchStatus;
  scheduled_for: string; // ISO yyyy-mm-dd
  sent_at: string | null;
  detail: string | null;
}

export type DocumentType = "fee_agreement" | "poa";
export type DocumentStatus = "sent" | "signed";

export interface DocumentRecord {
  id: number;
  lead_id: number;
  type: DocumentType;
  status: DocumentStatus;
  provider_ref: string | null;
  sent_at: string;
  signed_at: string | null;
}

export type ClaimStatus = "filed" | "paid";

export interface Claim {
  id: number;
  lead_id: number;
  attorney: string;
  filed_at: string;
  /** When we expect the disbursement (typically 2-3 months out). */
  expected_payout_date: string | null;
  surplus_amount: number;
  fee_pct: number;
  fee_amount: number;
  status: ClaimStatus;
  paid_at: string | null;
}
