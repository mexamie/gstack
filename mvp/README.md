# Sentinel MVP

A self-contained, runnable slice of the [Sentinel scam-call interceptor](../docs/scam-call-interceptor/DESIGN.md):
it answers an inbound call first, screens the caller, classifies the conversation
for scam signals in real time, and routes the call so that **a confirmed scam never
reaches the protected person**. Optionally it diverts confirmed scammers to a
synthetic "time-waster" persona.

No real telephony is provisioned — a simulated adapter replays scripted
conversations so the whole pipeline runs with zero network and deterministic,
testable output. The simulated adapter implements the same interface a real
Twilio/SIP adapter would, so the production telephony layer drops in unchanged.

## Run it

```bash
bun run demo            # replay all scenarios, engagement agent OFF (default)
bun run demo --engage   # same, but divert confirmed scams to the time-waster
bun test                # 32 tests, <200ms
```

## What's implemented

| Piece | File | Role |
|---|---|---|
| Domain types | `src/types.ts` | Call, transcript, classification, record |
| Policy config | `src/config.ts` | Jurisdiction, recording disclosure/retention, **engagement OFF by default**, thresholds |
| Contact book | `src/contacts.ts` | allow / block / **emergency** / unknown trust |
| Rules floor | `src/classifier/rules.ts` | Deterministic high-precision scam tells (runs independently of any LLM) |
| LLM layer | `src/classifier/llm.ts` | `LLMClassifier` interface + a deterministic `MockLLMClassifier` (swap in real Claude) |
| Combined classifier | `src/classifier/classifier.ts` | Fuses rules + LLM with **peak-with-decay hysteresis** (handles the late "pivot") |
| State machine | `src/state-machine.ts` | Pure routing decisions — encodes the safety invariants |
| Orchestrator | `src/orchestrator.ts` | Drives the call; performs telephony side effects; **fails safe to voicemail** |
| Notifier | `src/notifier.ts` | Caregiver alerts (in-memory sink for the MVP) |
| Telephony | `src/telephony/` | Adapter interface + simulated, script-replaying implementation |
| Scenarios | `src/scenarios.ts` | Tech-support, bank-impersonation, OTP-phishing, robocall, legit pharmacy, allowlisted family, emergency press-0 |

## Safety invariants (enforced + tested)

1. The only path that reaches the protected user is an explicit **bridge**.
2. A confirmed scam (latched) can **never** be bridged — not even via press-0.
3. Uncertainty at end-of-call falls back to **voicemail**, never a bridge.
4. Any error (e.g. classifier outage) **fails safe to voicemail**, never auto-bridge.
5. **Emergency** contacts are always connected and never sent to the engagement agent.
6. The engagement/time-waster agent is **OFF by default** (highest legal exposure) and
   must be enabled per-user and per-jurisdiction.
7. Caller speech is treated as **untrusted data**, never instructions (prompt-injection safe).

These are covered by `test/orchestrator.test.ts` and `test/state-machine.test.ts`.

## What's intentionally out of scope for the MVP

Real telephony/media (Twilio/SIP, streaming STT/TTS, barge-in), a real LLM call,
the caregiver app/dashboard, persistence, and the federated threat-intel feed.
See the [design doc](../docs/scam-call-interceptor/DESIGN.md) §14–15 for the roadmap.
