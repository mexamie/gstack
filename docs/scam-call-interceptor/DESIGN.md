# Sentinel — Scam-Call Interceptor

**A call-screening service that answers calls first, detects scams in real time, and
deploys an AI agent to safely engage scammers — wasting their time and shielding
elderly and vulnerable people from fraud.**

> Status: Design proposal (v0.1)
> Author: design draft
> Scope: end-to-end product + system architecture, MVP cut, and a phased roadmap.

---

## 1. Problem

Phone fraud disproportionately harms the elderly and the cognitively vulnerable.
Common attacks:

- **Impersonation scams** — "your grandson is in jail," "this is the IRS/HMRC," "this is your bank's fraud team."
- **Tech-support scams** — "we detected a virus on your computer."
- **Refund / overpayment scams** — "we owe you a refund, let me remote into your PC."
- **Robocalls / one-ring (wangiri)** — at-scale spam that softens targets for live attacks.

Why the vulnerable are hit hardest: they answer unknown numbers, trust authority,
struggle to spot social-engineering cues, and are reachable on landlines where
carrier-level spam filtering is weak. Existing tools (carrier spam labels,
blocklists) are **binary and reactive** — they block known-bad numbers but can't
reason about a *novel* live conversation, and they give the family no visibility.

## 2. Goals & non-goals

**Goals**

1. **Screen first.** Unknown/suspicious calls are answered by the system, never the human, until proven safe.
2. **Detect scams live.** Classify a call as scam/not-scam within seconds of speech, continuously.
3. **Protect the user.** A confirmed scam never reaches the protected person.
4. **Waste scammer time** (opt-in) with a believable AI "grandparent" persona that keeps scammers on the line and away from real victims.
5. **Keep family in the loop.** Caregivers get alerts, transcripts, and a dashboard.
6. **Be lawful and ethical by default** (see §8). Consent, recording law, and "do no harm" are first-class constraints, not afterthoughts.

**Non-goals**

- Not a general voicemail/IVR replacement (though it subsumes screening).
- Not a vigilante hacking tool — we never attack, dox, or call scammers back.
- Not a replacement for reporting to authorities — we *facilitate* reporting.
- No promise of 100% detection; we optimize for high recall on scams with a human-friendly fallback.

## 3. Personas

| Persona | Needs |
|---|---|
| **Protected user (Margaret, 78)** | Calls just "work"; legitimate calls (doctor, family, pharmacy) reach her; no confusing tech. |
| **Caregiver (David, her son)** | Confidence Mum is safe; alerts when something happens; ability to allowlist her contacts; a weekly digest. |
| **Operator / fraud analyst** | Aggregate scam intelligence; tune detection; export reports to law enforcement partners. |

## 4. High-level architecture

```
                         PSTN / Mobile network
                                  │
                        ┌─────────▼──────────┐
                        │  Telephony Gateway │  (SIP trunk / Twilio / carrier
                        │  + Media Server    │   conditional call forwarding)
                        └─────────┬──────────┘
                                  │ audio (RTP) + call metadata
                   ┌──────────────▼───────────────┐
                   │        Call Orchestrator       │  state machine per call
                   │  (screen → classify → route)   │
                   └───┬───────────┬────────────┬───┘
                       │           │            │
              ┌────────▼──┐  ┌─────▼─────┐  ┌───▼─────────────┐
              │  ASR      │  │  Scam     │  │  Engagement     │
              │ (stream   │  │ Classifier│  │  Agent (LLM +   │
              │  STT)     │  │ (LLM +    │  │  TTS persona,   │
              │           │  │  rules)   │  │  opt-in)        │
              └────────┬──┘  └─────┬─────┘  └───┬─────────────┘
                       │           │            │
                   ┌───▼───────────▼────────────▼───┐
                   │   Allow/Block + Identity        │  contacts, reputation,
                   │   + Threat-Intel store          │  shared scam-number feed
                   └───┬─────────────────────────────┘
                       │
        ┌──────────────▼───────────────┐     ┌────────────────────────┐
        │  Caregiver App / Dashboard    │◄────│  Notifications (push,  │
        │  (alerts, transcripts, rules) │     │  SMS, email)           │
        └───────────────────────────────┘     └────────────────────────┘
```

### Why "answer first"
The protected person's real number is **conditionally forwarded** to Sentinel
(carrier feature `*61`/`*21`, or a Sentinel-issued number that fronts the real
one). Sentinel answers, runs screening, and only bridges the human in when the
caller is trusted. The protected person's phone literally does not ring for
unknown callers until cleared.

## 5. Call lifecycle (state machine)

```
INCOMING
   │  caller in allowlist? ───────────────► BRIDGE_TO_USER (ring the human)
   │  caller in blocklist/known-scam? ────► REJECT or DIVERT_TO_AGENT
   ▼
SCREEN  (AI: "Hello, who's calling and what's it regarding?")
   │  capture intent, name, callback claim
   ▼
CLASSIFY  (rolling: every utterance → scam score)
   ├─ score < low      ──► LIKELY_LEGIT ──► BRIDGE_TO_USER (+ "I have David's mum's son on?")
   ├─ low ≤ score < hi  ──► UNSURE ──► HOLD + notify caregiver to decide / take over
   └─ score ≥ hi        ──► SCAM_CONFIRMED
                                │ engagement enabled? ──► DIVERT_TO_AGENT (time-waster)
                                │ else                 ──► POLITE_TERMINATE + log + report
ANY STATE → caregiver "barge-in" can take over or hang up.
END → persist transcript, recording (if lawful), scam features, outcome.
```

Key properties:

- **Fail safe = protect.** On any system error/timeout, default to *screening voicemail*, never auto-bridge an unknown caller.
- **Continuous classification.** A caller can sound fine for 20s then pivot ("now go to your bank app…"); we re-score every utterance, not just once.
- **Low latency.** Screening prompts and the agent must respond in <800ms perceived latency or scammers/humans get suspicious. Use streaming STT + streaming LLM + streaming TTS, barge-in detection, and short generated turns.

## 6. Scam detection

Two layers, combined:

**(a) Deterministic signals (cheap, fast, high-precision)**
- Caller reputation: shared scam-number feed, carrier STIR/SHAKEN attestation, spoofing heuristics (caller ID == user's own number, neighbor-spoofing patterns).
- Keyword/intent triggers: "gift card," "remote access / AnyDesk / TeamViewer," "do not tell your family," "stay on the line while you go to the bank," "your social security number is suspended."
- Behavioral: pressure + urgency + secrecy + payment-in-unusual-form is the classic fraud triad.

**(b) LLM classifier (contextual, handles novelty)**
- Input: rolling transcript + metadata + deterministic signals.
- Output: `{scam_probability, scam_type, risk_signals[], recommended_action, rationale}` via structured output.
- Runs incrementally; we keep a calibrated threshold per action (bridge vs hold vs divert). Calibration is tuned to favor **recall on scams** (a false "scam" just sends a real caller to voicemail/callback — annoying but safe; a false "legit" exposes the victim).

**Model choice:** classification and the engagement agent use the latest Claude
models (e.g. Opus 4.8 for the hard classification/agent reasoning, Haiku for
cheap first-pass filtering). Keep provider behind an interface so models can be
swapped.

**Avoiding the obvious failure:** scammers adapt. We must (1) not leak that a bot
is screening via tells, (2) retrain on captured scam transcripts, (3) keep
deterministic rules as a floor so a jailbroken/novel script still trips secrecy +
payment heuristics.

## 7. The engagement ("time-waster") agent

Opt-in. Inspired by Lenny / Jolly Roger, but LLM-driven and adaptive.

- **Persona:** a believable, slightly hard-of-hearing, friendly elderly character with a consistent backstory (no real PII — fully synthetic identity). Maintains state across the call.
- **Objective function:** maximize scammer time-on-call and extract intelligence (claimed company, callback numbers, payment instructions, mule account details, scripts) **without ever** providing real personal/financial data or following any instruction.
- **Hard guardrails (non-negotiable):**
  - Never read out real card/bank/SSN data — there is none to read; the persona is synthetic.
  - Never install software, visit URLs, or take any action the scammer requests.
  - Never threaten, harass, or use slurs; stay in a "confused but pleasant" register.
  - Never call anyone back; never initiate outbound contact with scammers.
  - Detect and refuse if the caller turns out to be a real, distressed person (e.g., a misdial) → drop persona, terminate politely.
- **Output:** structured intelligence record appended to the threat-intel store and the case report.

The agent runs as a constrained loop: STT → policy check → LLM (persona + guardrail system prompt) → safety filter → TTS, with a watchdog that terminates if guardrails trip or the call exceeds a max duration.

## 8. Legal, privacy & ethics (first-class)

This product touches recording law, telecom regulation, and vulnerable-adult
safeguarding. Design constraints:

- **Call recording consent.** Recording law varies (one-party vs all-party/two-party consent jurisdictions; GDPR in the EU/UK). Design:
  - Configurable per-jurisdiction recording policy; default to an **audible disclosure** ("this call may be recorded and screened") that satisfies all-party-consent regimes.
  - The *protected user* consents at enrollment; the *caller* gets disclosure. For the engagement agent, jurisdictions that forbid recording without consent → still permit screening but disable retention of audio (keep only derived features/transcript metadata where lawful). **This is a legal-review gate, not a code decision.**
- **Data minimization & GDPR/CCPA.** Store the minimum; encrypt at rest and in transit; clear retention windows; right-to-erasure; transcripts are sensitive personal data.
- **Consent & capacity.** The protected user (or their legal guardian/power-of-attorney) must consent to screening on their behalf. Caregiver access is scoped and auditable.
- **No entrapment / no harassment.** We engage only callers the system has classified as scammers on calls *they* initiated; we never bait, never call out, never retaliate.
- **Don't impede emergencies.** Allowlist + heuristics must let through hospitals, care services, emergency callbacks. Provide a fast "this was legit" recovery path (callback + permanent allowlist).
- **Transparency.** Caregiver dashboard shows exactly what was recorded/stored and why.
- **Reporting.** One-click export of scam evidence to the relevant national fraud line (e.g., FTC, Action Fraud) — facilitate, don't replace, official channels.

> Action item: every jurisdiction's recording/telecom rules require sign-off from
> qualified counsel before launch in that region. The architecture makes the
> policy configurable so legal can set it without code changes.

## 9. Tech stack (proposed)

| Layer | Choice | Why |
|---|---|---|
| Telephony | Twilio Programmable Voice / SIP trunk; carrier conditional-call-forward for landlines | Mature media APIs, global numbers, STIR/SHAKEN data |
| Media/streaming | WebRTC/RTP → media server (e.g. Twilio Media Streams / LiveKit) | Low-latency duplex audio |
| STT | Streaming speech-to-text (e.g. Deepgram / Whisper-streaming) | Real-time partial transcripts, barge-in |
| LLM | Claude (Opus 4.8 for reasoning/agent, Haiku for cheap filter) behind a provider interface | Best reasoning + structured output; swappable |
| TTS | Low-latency streaming neural TTS with a warm elderly voice | Believable persona, fast first-byte |
| Orchestrator | Stateful service (Node/TS or Go), per-call actor/state machine | Deterministic call control |
| Datastore | Postgres (cases, rules, contacts) + object store (audio, where lawful) + Redis (live call state) | Standard, auditable |
| Threat intel | Shared scam-number/feature store, optionally federated across tenants | Network effect on detection |
| Apps | Caregiver mobile/web app; push/SMS/email notifications | Family visibility & control |
| Infra | Cloud, region-pinned for data residency; encrypted; SOC2 path | Compliance |

## 10. Data model (core entities)

```
ProtectedUser(id, name, real_number, screening_number, jurisdiction,
              consent_record, engagement_opt_in, risk_profile)
Caregiver(id, name, contact, role)  ── ProtectedUser  (many-to-many, scoped perms)
Contact(id, user_id, number, label, trust=allow|block|unknown)
Call(id, user_id, from_number, attestation, started_at, ended_at,
     state, classification, scam_type, action_taken, duration_engaged)
Utterance(id, call_id, ts, speaker, text)          # transcript
Recording(id, call_id, uri, lawful_basis, retention_until)  # optional
ScamIntel(id, call_id, claimed_company, callback_numbers[], payment_method,
          script_signature, mule_accounts[])
Notification(id, user_id, call_id, channel, sent_at, ack)
ThreatFeedEntry(number, score, sources[], last_seen)
```

## 11. APIs (sketch)

- `POST /calls/incoming` — telephony webhook; creates Call, returns initial media plan.
- `WS /calls/{id}/media` — duplex audio stream (STT in, TTS out).
- `POST /calls/{id}/classify` — internal; returns rolling classification.
- `POST /calls/{id}/action` — bridge | hold | divert | terminate (caregiver barge-in too).
- `GET /users/{id}/calls` — caregiver history + transcripts.
- `POST /users/{id}/contacts` — manage allow/block list.
- `POST /calls/{id}/report` — export evidence to fraud authority.
- `POST /webhooks/caregiver` — push notifications.

## 12. Safety, abuse & failure modes

| Risk | Mitigation |
|---|---|
| Legit caller misclassified as scam | Bias thresholds to "hold + voicemail + callback," not hard reject; easy allowlist recovery; caregiver review |
| Scammer detects the bot | No robotic tells; randomized persona timing; deterministic floor rules independent of LLM |
| LLM jailbreak via the caller | Caller text is untrusted input; guardrail system prompt + output safety filter + watchdog; agent has no tools that can act on instructions |
| Recording-law violation | Per-jurisdiction policy engine; disclosure prompt; legal sign-off gate |
| Emergency call blocked | Emergency/healthcare allowlist; "press 0 for urgent" human-handoff path; rapid recovery |
| Our number itself gets spam-flagged | Rotate/warm numbers, register for branded caller ID |
| PII leakage from transcripts | Encryption, minimization, retention windows, RBAC, audit log |
| Caregiver overload (alert fatigue) | Severity-tiered alerts; weekly digest for low-severity |

## 13. Metrics

- **Protective:** % of confirmed scams that never reached the user (target ~100%); false-bridge rate (must be ~0).
- **Quality:** scam-detection precision/recall; mean time-to-classification.
- **Disruption:** median/aggregate scammer time wasted; intel records produced; numbers reported.
- **User trust:** legit-call deliverability; false-positive complaints; caregiver NPS.

## 14. MVP cut (build first)

Smallest thing that protects someone:

1. Sentinel screening number + conditional forwarding for one user.
2. Streaming STT + a single screening prompt ("who's calling, regarding what?").
3. Allowlist (bridge) / unknown (screen + classify) / blocklist (reject).
4. LLM classifier with deterministic keyword floor → action: bridge / voicemail+notify / terminate.
5. Caregiver SMS/push alert with a transcript link.
6. Audible recording disclosure + per-jurisdiction on/off for retention.

**Deliberately deferred:** the engagement/time-waster agent (Phase 2 — higher
legal + adaptivity bar), threat-intel federation, multi-language, and automated
authority reporting.

## 15. Roadmap

- **Phase 1 — Shield (MVP):** screen + classify + protect + alert. Recording-law-safe. One region.
- **Phase 2 — Engage:** opt-in time-waster agent with hard guardrails; intel capture.
- **Phase 3 — Network:** federated threat feed; cross-user number reputation; adaptive retraining on captured scam scripts.
- **Phase 4 — Report & scale:** one-click authority reporting; multi-language personas; carrier/B2B partnerships for at-scale deployment.

---

### Appendix A — Effort estimate (human team vs CC+gstack)

| Component | Human team | CC + gstack | Compression |
|---|---|---|---|
| Telephony + media plumbing (MVP) | 1 week | ~30 min scaffold + integ | ~30x |
| STT/TTS streaming integration | 3 days | ~30 min | ~30x |
| LLM classifier + guardrail prompts | 3 days | ~30 min | ~30x |
| Caregiver app (alerts + transcript view) | 1 week | ~1 hour | ~20x |
| Legal/compliance policy design | 2 days | 4 hours (drafting; counsel still required) | ~3x |

Caveat: legal sign-off and carrier provisioning are real-world calendar time that
AI cannot compress.
