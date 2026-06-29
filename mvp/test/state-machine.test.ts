import { describe, expect, test } from "bun:test";
import { finalRoute, initialRoute, turnRoute } from "../src/state-machine";

const base = { low: 0.35, high: 0.7, latched: false, engagementEnabled: false, pressedZero: false };

describe("initial trust gate", () => {
  test("allow bridges immediately", () => {
    expect(initialRoute("allow")).toEqual({ action: "bridge", state: "bridged", terminal: true });
  });
  test("emergency bridges immediately", () => {
    expect(initialRoute("emergency").action).toBe("bridge");
  });
  test("block rejects", () => {
    expect(initialRoute("block")).toEqual({ action: "terminate", state: "rejected", terminal: true });
  });
  test("unknown goes to screening", () => {
    expect(initialRoute("unknown").terminal).toBe(false);
  });
});

describe("per-turn routing safety invariants", () => {
  test("high risk with engagement OFF terminates", () => {
    const r = turnRoute({ trust: "unknown", score: 0.9, ...base });
    expect(r.action).toBe("terminate");
    expect(r.terminal).toBe(true);
  });

  test("high risk with engagement ON diverts to time-waster", () => {
    const r = turnRoute({ trust: "unknown", score: 0.9, ...base, engagementEnabled: true });
    expect(r.action).toBe("engage");
  });

  test("mid risk holds, never bridges", () => {
    const r = turnRoute({ trust: "unknown", score: 0.5, ...base });
    expect(r.action).toBe("hold");
  });

  test("press-0 bridges a low-risk caller", () => {
    const r = turnRoute({ trust: "unknown", score: 0.1, ...base, pressedZero: true });
    expect(r.action).toBe("bridge");
  });

  test("press-0 is IGNORED once a scam has latched (cannot bridge a scammer)", () => {
    const r = turnRoute({ trust: "unknown", score: 0.9, ...base, latched: true, pressedZero: true });
    expect(r.action).not.toBe("bridge");
    expect(r.action).toBe("terminate");
  });

  test("emergency trust is never sent to engagement", () => {
    const r = turnRoute({ trust: "emergency", score: 0.9, ...base, engagementEnabled: true });
    expect(r.action).not.toBe("engage");
  });
});

describe("end-of-call fallback", () => {
  test("low score bridges", () => {
    expect(finalRoute(0.1, 0.35).action).toBe("bridge");
  });
  test("uncertain score falls back to voicemail, never bridge", () => {
    expect(finalRoute(0.5, 0.35).action).toBe("voicemail");
  });
});
