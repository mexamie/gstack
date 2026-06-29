import { createDb } from "./db.ts";
import { importCsv } from "./services/importer.ts";
import { runDueTouches } from "./services/campaigns.ts";
import { deadlineAlerts } from "./services/stats.ts";
import { STAGE_LABELS } from "./pipeline.ts";

const [cmd, ...rest] = process.argv.slice(2);
const db = createDb();

switch (cmd) {
  case "import": {
    // bun run import <countyId> <path-to-csv>
    const countyId = Number(rest[0]);
    const file = rest[1];
    if (!countyId || !file) {
      console.error("usage: bun run import <countyId> <csvPath>");
      process.exit(1);
    }
    const csv = await Bun.file(file).text();
    console.log(importCsv(db, csv, { countyId }));
    break;
  }
  case "campaign:run": {
    // Run daily (cron). Dispatches every due touch.
    console.log(await runDueTouches(db));
    break;
  }
  case "alerts": {
    const within = Number(rest[0] ?? 60);
    const alerts = deadlineAlerts(db, within);
    if (alerts.length === 0) {
      console.log(`No claim deadlines within ${within} days.`);
    }
    for (const a of alerts) {
      console.log(
        `[${a.daysLeft}d left] ${a.lead.owner_name} — $${a.lead.surplus_amount} — ` +
          `${STAGE_LABELS[a.lead.stage]} — deadline ${a.lead.claim_deadline}`,
      );
    }
    break;
  }
  default:
    console.error("commands: import | campaign:run | alerts");
    process.exit(1);
}
