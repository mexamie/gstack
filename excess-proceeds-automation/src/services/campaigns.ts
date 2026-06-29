import type { DB } from "../db.ts";
import type { Channel, Lead, Touch } from "../types.ts";
import { getLead, setStage } from "./leads.ts";
import { todayISO, addDays } from "../util.ts";

export interface SequenceStep {
  step_no: number;
  week: number;
  channel: Channel;
  /** Days from enrollment that this touch fires. */
  offsetDays: number;
}

/**
 * The 4-week multi-channel cadence from the class action items:
 * "Call/text/email each owner each week for at least 4 weeks."
 */
export const DEFAULT_SEQUENCE: SequenceStep[] = [
  { step_no: 1, week: 1, channel: "mail", offsetDays: 0 },
  { step_no: 2, week: 1, channel: "voicemail", offsetDays: 2 },
  { step_no: 3, week: 2, channel: "sms", offsetDays: 7 },
  { step_no: 4, week: 2, channel: "call", offsetDays: 9 },
  { step_no: 5, week: 3, channel: "mail", offsetDays: 14 },
  { step_no: 6, week: 3, channel: "voicemail", offsetDays: 16 },
  { step_no: 7, week: 4, channel: "call", offsetDays: 21 },
  { step_no: 8, week: 4, channel: "email", offsetDays: 23 },
];

/**
 * A channel sender. Real adapters: Lob/PostGrid (mail), Slybroadcast/Drop Cowboy
 * (voicemail), Twilio (sms/call), an ESP (email). The mock just records intent.
 */
export type ChannelSender = (lead: Lead, touch: Touch) => Promise<string>;

export const mockSenders: Record<Channel, ChannelSender> = {
  mail: async (l) => `mock: postcard queued to ${l.owner_name}`,
  voicemail: async (l) => `mock: ringless VM dropped for ${l.owner_name}`,
  sms: async (l) => `mock: text sent to ${l.owner_name}`,
  call: async (l) => `mock: call task created for ${l.owner_name}`,
  email: async (l) => `mock: email sent to ${l.owner_name}`,
};

/**
 * Enroll a traced lead into the drip. Schedules every touch and moves the lead
 * to `outreach`. Refuses to enroll opted-out leads.
 */
export function enrollLead(
  db: DB,
  leadId: number,
  sequence: SequenceStep[] = DEFAULT_SEQUENCE,
  startDate: string = todayISO(),
): Touch[] {
  const lead = getLead(db, leadId);
  if (!lead) throw new Error(`Lead ${leadId} not found`);
  if (lead.opt_out) throw new Error(`Lead ${leadId} has opted out; cannot enroll`);

  const insert = db.query(
    `INSERT INTO touches (lead_id, step_no, week, channel, status, scheduled_for)
     VALUES ($lead_id, $step_no, $week, $channel, 'scheduled', $scheduled_for)
     RETURNING *`,
  );
  const touches: Touch[] = [];
  const tx = db.transaction(() => {
    for (const s of sequence) {
      touches.push(
        insert.get({
          $lead_id: leadId,
          $step_no: s.step_no,
          $week: s.week,
          $channel: s.channel,
          $scheduled_for: addDays(startDate, s.offsetDays),
        }) as Touch,
      );
    }
  });
  tx();

  if (lead.stage === "traced") setStage(db, leadId, "outreach");
  return touches;
}

export interface RunResult {
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * Process every touch due on or before `asOf`. This is the cron entrypoint —
 * run it daily. Opt-outs are skipped; everything else is dispatched to its sender.
 */
export async function runDueTouches(
  db: DB,
  senders: Record<Channel, ChannelSender> = mockSenders,
  asOf: string = todayISO(),
): Promise<RunResult> {
  const due = db
    .query(
      `SELECT * FROM touches
       WHERE status = 'scheduled' AND scheduled_for <= ?
       ORDER BY scheduled_for ASC`,
    )
    .all(asOf) as Touch[];

  const result: RunResult = { sent: 0, skipped: 0, failed: 0 };
  for (const touch of due) {
    const lead = getLead(db, touch.lead_id);
    if (!lead || lead.opt_out || lead.stage === "dead") {
      db.query(`UPDATE touches SET status = 'skipped' WHERE id = ?`).run(touch.id);
      result.skipped++;
      continue;
    }
    // Stop touching leads that already responded or moved further down funnel.
    if (lead.stage !== "outreach") {
      db.query(`UPDATE touches SET status = 'skipped' WHERE id = ?`).run(touch.id);
      result.skipped++;
      continue;
    }
    try {
      const detail = await senders[touch.channel](lead, touch);
      db.query(
        `UPDATE touches SET status = 'sent', sent_at = datetime('now'), detail = ?
         WHERE id = ?`,
      ).run(detail, touch.id);
      result.sent++;
    } catch (e) {
      db.query(`UPDATE touches SET status = 'failed', detail = ? WHERE id = ?`).run(
        String(e),
        touch.id,
      );
      result.failed++;
    }
  }
  return result;
}

/** Owner responded — pause the drip and advance to `engaged`. */
export function recordResponse(db: DB, leadId: number): Lead {
  db.query(
    `UPDATE touches SET status = 'skipped'
     WHERE lead_id = ? AND status = 'scheduled'`,
  ).run(leadId);
  return setStage(db, leadId, "engaged");
}

export function listTouches(db: DB, leadId: number): Touch[] {
  return db
    .query(`SELECT * FROM touches WHERE lead_id = ? ORDER BY scheduled_for ASC`)
    .all(leadId) as Touch[];
}
