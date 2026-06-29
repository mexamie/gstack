import { describe, expect, test } from "bun:test";
import { scanRules } from "../src/classifier/rules";
import { MockLLMClassifier } from "../src/classifier/llm";
import { CallClassifier } from "../src/classifier/classifier";
import { defaultConfig } from "../src/config";

describe("deterministic rules floor", () => {
  test("fires on remote-access tech-support tell", () => {
    const r = scanRules("please install anydesk so I can remote into your pc");
    expect(r.signals.some((s) => s.id === "remote_access")).toBe(true);
    expect(r.scamType).toBe("tech_support");
    expect(r.score).toBeGreaterThan(0.4);
  });

  test("stacks signals to a higher score (probabilistic OR)", () => {
    const one = scanRules("transfer your funds now").score;
    const many = scanRules(
      "transfer your funds now, read me the one-time code, and don't tell anyone",
    ).score;
    expect(many).toBeGreaterThan(one);
    expect(many).toBeLessThan(1);
  });

  test("stays silent on a benign pharmacy call", () => {
    const r = scanRules("your prescription is ready for pickup, no rush");
    expect(r.signals).toHaveLength(0);
    expect(r.score).toBe(0);
  });
});

describe("mock LLM classifier", () => {
  test("scores pressure + payment as risky", async () => {
    const v = await new MockLLMClassifier().classify(
      "this is urgent, you must pay the fee immediately",
    );
    expect(v.scamProbability).toBeGreaterThan(0.4);
  });

  test("pulls benign service calls down", async () => {
    const v = await new MockLLMClassifier().classify(
      "reminder that your appointment booking is confirmed",
    );
    expect(v.scamProbability).toBe(0);
  });
});

describe("combined classifier hysteresis", () => {
  test("latches scam verdict even after a calm follow-up turn (pivot handling)", async () => {
    const c = new CallClassifier(new MockLLMClassifier(), defaultConfig.thresholds);
    await c.update("hello, lovely weather today");
    const damning = await c.update(
      "now go to your bank app and transfer your funds, and don't tell anyone",
    );
    expect(damning.scamProbability).toBeGreaterThanOrEqual(defaultConfig.thresholds.high);
    // A subsequent innocuous line must NOT drop the verdict below the high band.
    const after = await c.update("anyway, thanks for your time");
    expect(after.scamProbability).toBeGreaterThanOrEqual(defaultConfig.thresholds.high);
  });

  test("legit call never crosses the low threshold", async () => {
    const c = new CallClassifier(new MockLLMClassifier(), defaultConfig.thresholds);
    await c.update("hello this is the pharmacy");
    const v = await c.update("your prescription is ready for pickup whenever convenient");
    expect(v.scamProbability).toBeLessThan(defaultConfig.thresholds.low);
  });
});
