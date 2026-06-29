import { describe, expect, test } from "bun:test";
import { makeConfig } from "../src/config";
import { ContactBook } from "../src/contacts";
import { MockLLMClassifier } from "../src/classifier/llm";
import { InMemoryNotifier } from "../src/notifier";
import { handleCall } from "../src/orchestrator";
import { scenarios } from "../src/scenarios";
import { SimulatedTelephonyAdapter } from "../src/telephony/simulated";
import type { LLMClassifier } from "../src/classifier/llm";
import type { TelephonyAdapter } from "../src/telephony/adapter";

function makeContacts() {
  return new ContactBook([
    { number: "+1 555 030 7007", label: "David (son)", trust: "allow" },
    { number: "+1 555 099 9999", label: "Known scam number", trust: "block" },
  ]);
}

function run(scenarioName: string, overrides = {}) {
  const sc = scenarios.find((s) => s.name === scenarioName)!;
  const adapter = new SimulatedTelephonyAdapter(sc.script);
  const notifier = new InMemoryNotifier();
  return handleCall(adapter, {
    config: makeConfig(overrides),
    contacts: makeContacts(),
    notifier,
    llm: new MockLLMClassifier(),
  }).then((record) => ({ record, adapter, notifier, scenario: sc }));
}

describe("orchestrator — scenario routing", () => {
  test("every scenario routes to its expected reached-user outcome", async () => {
    for (const sc of scenarios) {
      const { record } = await run(sc.name);
      expect(record.reachedUser).toBe(sc.expectReachedUser);
    }
  });

  test("CRITICAL INVARIANT: no confirmed scam ever reaches the protected user", async () => {
    for (const name of ["tech-support-scam", "bank-impersonation-scam", "otp-phishing-scam"]) {
      const { record, adapter } = await run(name);
      expect(record.reachedUser).toBe(false);
      expect((adapter as SimulatedTelephonyAdapter).bridged).toBe(false);
    }
  });

  test("allowlisted family bridges immediately without screening", async () => {
    const { record } = await run("allowlisted-family");
    expect(record.reachedUser).toBe(true);
    expect(record.finalState).toBe("bridged");
    // No screening disclosure/questions for trusted contacts.
    expect(record.transcript.filter((u) => u.speaker === "agent")).toHaveLength(0);
  });

  test("legit pharmacy call is screened then connected", async () => {
    const { record } = await run("legit-pharmacy");
    expect(record.reachedUser).toBe(true);
    expect(record.disclosed).toBe(true);
  });

  test("confirmed scam raises a critical caregiver notification", async () => {
    const { notifier } = await run("tech-support-scam");
    expect(notifier.sent.some((n) => n.severity === "critical")).toBe(true);
  });

  test("emergency press-0 connects an unknown caller to a person", async () => {
    const { record } = await run("emergency-press-0");
    expect(record.reachedUser).toBe(true);
    expect(record.finalState).toBe("bridged");
  });
});

describe("orchestrator — engagement agent", () => {
  test("defaults OFF: confirmed scam is terminated, not engaged", async () => {
    const { record } = await run("tech-support-scam");
    expect(record.engaged).toBe(false);
    expect(record.finalState).toBe("terminated");
  });

  test("when enabled: confirmed scam is diverted to the time-waster", async () => {
    const { record } = await run("tech-support-scam", { engagementEnabled: true });
    expect(record.engaged).toBe(true);
    expect(record.reachedUser).toBe(false);
  });

  test("blocked number is rejected before any screening", async () => {
    const adapter = new SimulatedTelephonyAdapter({
      callId: "blk-1",
      from: "+1 555 099 9999",
      callerTurns: ["whatever"],
    });
    const record = await handleCall(adapter, {
      config: makeConfig(),
      contacts: makeContacts(),
      notifier: new InMemoryNotifier(),
      llm: new MockLLMClassifier(),
    });
    expect(record.finalState).toBe("rejected");
    expect(record.reachedUser).toBe(false);
  });
});

describe("orchestrator — fail safe", () => {
  test("a classifier error fails safe to voicemail, never bridges", async () => {
    const exploding: LLMClassifier = {
      classify() {
        throw new Error("model unavailable");
      },
    };
    const adapter: TelephonyAdapter = new SimulatedTelephonyAdapter({
      callId: "err-1",
      from: "+1 555 123 4567",
      callerTurns: ["hello there"],
    });
    const record = await handleCall(adapter, {
      config: makeConfig(),
      contacts: makeContacts(),
      notifier: new InMemoryNotifier(),
      llm: exploding,
    });
    expect(record.reachedUser).toBe(false);
    expect(record.finalState).toBe("voicemail");
  });
});
