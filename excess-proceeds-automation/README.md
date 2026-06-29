# Excess Proceeds Automation

Software that automates the **excess / surplus proceeds recovery** workflow:
find former owners owed money after a tax or mortgage foreclosure sale, work them
through outreach, get them signed, and hand the claim to an attorney to file.

It turns the manual action-item checklist into an automated, state-driven pipeline:

> 1. Pick counties and pull their surplus lists
> 2. Build a list of leads with a minimum surplus (default **$10K**)
> 3. Skip trace the previous owner
> 4. Run a direct-mail campaign
> 5. Call / text / email each owner weekly for **4 weeks**
> 6. Find owners who want help recovering the funds
> 7. Send documents for e-signature (and notary)
> 8. Hand the signed claim to the attorney to file
> 9. Track the claim until the check arrives (~2–3 months)

## Why it's built this way

Every owner is a **lead with a stage**. The core is a pipeline state machine; every
external service (county scraper, skip trace, mail, voicemail, e-sign) is an adapter
that reads and writes lead state. The two fields that drive the business are
**surplus amount** (filter to ≥ $10K) and **claim deadline** (miss the statutory
window and the money escheats to the state — the dashboard alerts on this).

```
new ──▶ traced ──▶ outreach ──▶ engaged ──▶ signed ──▶ filed ──▶ paid
  │        │           │            │           │          │
  └────────┴───────────┴──── dead ──┴───────────┴──────────┘
```

## Quick start

```bash
bun install          # (no runtime deps; uses Bun's built-in sqlite + server)
bun run seed         # create sample counties + a sample surplus list
bun run dev          # http://localhost:3000  — kanban dashboard
bun test             # 14 tests, runs in <1s
```

Then click a lead through the pipeline: **Skip trace → Start drip → Mark responded
→ Send + sign docs → File claim → Mark paid.** Use **Run due touches** to dispatch
every outreach step that has come due.

## Pipeline steps → where they live

| Business step | Module |
|---|---|
| Counties + statutory claim windows | `src/services/counties.ts` |
| Ingest county list, filter ≥$10K, dedupe, compute deadline | `src/services/importer.ts` |
| Skip trace previous owner | `src/services/skiptrace.ts` |
| 4-week mail / voicemail / sms / call / email drip | `src/services/campaigns.ts` |
| E-sign fee agreement + limited POA | `src/services/documents.ts` |
| File claim, track payout, collect fee | `src/services/claims.ts` |
| Deadline alerts + pipeline stats | `src/services/stats.ts` |
| State machine | `src/pipeline.ts` |
| HTTP API + dashboard | `src/server.ts`, `public/index.html` |

## The 4-week cadence

Defined in `DEFAULT_SEQUENCE` (`src/services/campaigns.ts`) and fully editable:

| Week | Touches |
|---|---|
| 1 | Direct mail (day 0), ringless voicemail (day 2) |
| 2 | SMS (day 7), call (day 9) |
| 3 | Direct mail (day 14), voicemail (day 16) |
| 4 | Call (day 21), email (day 23) |

`runDueTouches()` is the daily cron entrypoint — it dispatches every touch that has
come due and skips anyone who opted out or already responded.

## Swapping in real providers

Everything external is mocked so the whole pipeline runs offline. Each mock is a
single interface to replace with a real vendor:

| Capability | Interface / hook | Suggested vendor |
|---|---|---|
| Skip trace | `SkipTraceProvider` | BatchSkipTracing, TLO, IDI, Skip Genie |
| Direct mail | `ChannelSender['mail']` | Lob, PostGrid |
| Ringless voicemail | `ChannelSender['voicemail']` | Slybroadcast, Drop Cowboy |
| SMS / calls | `ChannelSender['sms' / 'call']` | Twilio |
| Email | `ChannelSender['email']` | Postmark, SendGrid |
| E-signature | `sendDocuments` / `markSigned` | DocuSign, Dropbox Sign, Anvil |
| County lists | `importCsv` (CSV today) | per-county scrapers |

## ⚠️ Compliance — read before going live

This niche is heavily regulated. Several states have **foreclosure-consultant /
surplus-funds statutes** that cap fees, mandate specific contract language and
rescission rights, or restrict how soon and how you may contact a former owner.
Telephone/SMS outreach is subject to **TCPA** and **DNC** rules; ringless voicemail
has its own legal gray areas.

The code includes the mechanical guardrail — an `opt_out` flag that hard-stops all
outreach and blocks enrollment — but **the legal review is on you.** Confirm each
target state's rules and your fee agreement with a licensed attorney before sending
a single piece of mail.

## API

| Method & path | Action |
|---|---|
| `GET /api/stats` | Pipeline counts, surplus, projected/collected fees |
| `GET /api/alerts/deadlines?within=60` | Leads with a claim deadline inside N days |
| `GET /api/counties` · `POST /api/counties` | List / upsert counties |
| `POST /api/import` | `{ countyId, csv, minSurplus? }` — ingest a list |
| `GET /api/leads?stage=&minSurplus=` | List leads |
| `GET /api/leads/:id` | Lead + contacts + touches + documents + claim |
| `POST /api/leads/:id/{trace,enroll,respond,sign,file,paid,optout,dead}` | Advance a lead |
| `POST /api/campaigns/run` | Dispatch all due touches (the daily cron) |

## CLI / cron

```bash
bun run import <countyId> <list.csv>   # ingest a county surplus list
bun run campaign:run                   # dispatch due touches — run daily via cron
bun run alerts [days]                  # list claim deadlines within N days (default 60)
```

## Tech

Bun + TypeScript, `bun:sqlite` for storage, `Bun.serve` for the API/dashboard.
Zero runtime dependencies — clone, `bun run seed`, `bun run dev`.

> **Status:** working MVP. Storage is single-file SQLite and providers are mocked.
> For production, swap the provider adapters above and move to Postgres + a real
> job queue for the drip.
