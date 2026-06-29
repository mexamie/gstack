import { createDb, type DB } from "./db.ts";
import { listCounties, upsertCounty } from "./services/counties.ts";
import { getLead, listLeads, setStage, optOut } from "./services/leads.ts";
import { importCsv } from "./services/importer.ts";
import { traceLead, listContacts, MockSkipTraceProvider } from "./services/skiptrace.ts";
import {
  enrollLead,
  runDueTouches,
  recordResponse,
  listTouches,
} from "./services/campaigns.ts";
import { sendDocuments, markSigned, listDocuments } from "./services/documents.ts";
import { fileClaim, markClaimPaid, getClaim } from "./services/claims.ts";
import { pipelineStats, deadlineAlerts } from "./services/stats.ts";
import type { Stage } from "./types.ts";

const tracer = new MockSkipTraceProvider();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json" },
  });
}
const ok = (d: unknown) => json(d);
const bad = (msg: string, status = 400) => json({ error: msg }, status);

export function buildHandler(db: DB) {
  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    const idMatch = path.match(/^\/api\/leads\/(\d+)(\/[a-z]+)?$/);
    const leadId = idMatch ? Number(idMatch[1]) : null;
    const action = idMatch?.[2]?.slice(1);

    try {
      // Static dashboard
      if (path === "/" || path === "/index.html") {
        return new Response(Bun.file("public/index.html"));
      }

      if (path === "/api/stats" && method === "GET") return ok(pipelineStats(db));

      if (path === "/api/alerts/deadlines" && method === "GET") {
        const within = Number(url.searchParams.get("within") ?? 60);
        return ok(deadlineAlerts(db, within));
      }

      if (path === "/api/counties") {
        if (method === "GET") return ok(listCounties(db));
        if (method === "POST") return ok(upsertCounty(db, await req.json()));
      }

      if (path === "/api/import" && method === "POST") {
        const body = await req.json();
        if (!body.countyId || typeof body.csv !== "string")
          return bad("countyId and csv are required");
        return ok(importCsv(db, body.csv, { countyId: body.countyId, minSurplus: body.minSurplus }));
      }

      if (path === "/api/campaigns/run" && method === "POST") {
        return ok(await runDueTouches(db));
      }

      if (path === "/api/leads" && method === "GET") {
        const stage = url.searchParams.get("stage") as Stage | null;
        const minSurplus = url.searchParams.get("minSurplus");
        return ok(
          listLeads(db, {
            stage: stage ?? undefined,
            minSurplus: minSurplus ? Number(minSurplus) : undefined,
          }),
        );
      }

      if (leadId != null) {
        const lead = getLead(db, leadId);
        if (!lead) return bad(`Lead ${leadId} not found`, 404);

        if (!action && method === "GET") {
          return ok({
            lead,
            contacts: listContacts(db, leadId),
            touches: listTouches(db, leadId),
            documents: listDocuments(db, leadId),
            claim: getClaim(db, leadId),
          });
        }

        if (method === "POST") {
          switch (action) {
            case "trace":
              return ok(await traceLead(db, leadId, tracer));
            case "enroll":
              return ok(enrollLead(db, leadId));
            case "respond":
              return ok(recordResponse(db, leadId));
            case "sign":
              sendDocuments(db, leadId);
              return ok(markSigned(db, leadId));
            case "file": {
              const body = await req.json().catch(() => ({}));
              return ok(fileClaim(db, leadId, { attorney: body.attorney ?? "House Counsel" }));
            }
            case "paid":
              return ok(markClaimPaid(db, leadId));
            case "optout":
              return ok(optOut(db, leadId));
            case "dead": {
              const body = await req.json().catch(() => ({}));
              return ok(setStage(db, leadId, "dead", body.reason));
            }
          }
        }
      }

      return bad("Not found", 404);
    } catch (e) {
      return bad(String(e instanceof Error ? e.message : e), 400);
    }
  };
}

// Entrypoint
if (import.meta.main) {
  const db = createDb();
  const port = Number(process.env.PORT ?? 3000);
  Bun.serve({ port, fetch: buildHandler(db) });
  console.log(`Excess-proceeds API + dashboard on http://localhost:${port}`);
}
