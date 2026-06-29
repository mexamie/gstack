/**
 * Demo runner: replays every scenario through the full Sentinel pipeline and
 * prints the call flow + routing decision. Run with `bun run demo`.
 *
 * Toggle the engagement (time-waster) agent with `--engage` to see a confirmed
 * scam diverted to the synthetic persona instead of a polite hang-up.
 */
import { makeConfig } from "./config";
import { ContactBook } from "./contacts";
import { MockLLMClassifier } from "./classifier/llm";
import { InMemoryNotifier } from "./notifier";
import { handleCall } from "./orchestrator";
import { scenarios } from "./scenarios";
import { SimulatedTelephonyAdapter } from "./telephony/simulated";
import type { CallRecord } from "./types";

const engage = process.argv.includes("--engage");

const config = makeConfig({
  jurisdiction: "demo",
  engagementEnabled: engage,
  recording: { discloseToCaller: true, retain: false },
});

const contacts = new ContactBook([
  { number: "+1 555 030 7007", label: "David (son)", trust: "allow" },
  { number: "+1 555 070 0000", label: "Riverside Hospital", trust: "emergency" },
  { number: "+1 555 099 9999", label: "Known scam number", trust: "block" },
]);

const C = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
};

function speakerColor(s: string): string {
  switch (s) {
    case "caller":
      return C.yellow;
    case "agent":
      return C.cyan;
    case "user":
      return C.green;
    default:
      return C.gray;
  }
}

function outcomeBanner(r: CallRecord): string {
  if (r.reachedUser) return `${C.green}✓ CONNECTED to protected user${C.reset}`;
  if (r.engaged) return `${C.red}⏱ SCAM — engaging time-waster agent${C.reset}`;
  if (r.finalState === "terminated" || r.finalState === "rejected")
    return `${C.red}✗ SCAM blocked — user shielded${C.reset}`;
  return `${C.yellow}⤓ Sent to voicemail (inconclusive)${C.reset}`;
}

async function main() {
  console.log(
    `${C.bold}Sentinel scam-call interceptor — demo${C.reset} ${C.dim}(engagement ${
      engage ? "ON" : "OFF"
    }, recording-disclosure ON, retention OFF)${C.reset}\n`,
  );

  let protectedCount = 0;
  for (const sc of scenarios) {
    const notifier = new InMemoryNotifier();
    const adapter = new SimulatedTelephonyAdapter(sc.script);
    const record = await handleCall(adapter, {
      config,
      contacts,
      notifier,
      llm: new MockLLMClassifier(),
    });

    console.log(`${C.bold}▶ ${sc.name}${C.reset} ${C.dim}— ${sc.description}${C.reset}`);
    console.log(`${C.gray}  from ${record.from} (trust: ${record.trust})${C.reset}`);
    for (const u of record.transcript) {
      const col = speakerColor(u.speaker);
      console.log(`  ${col}${u.speaker.padEnd(7)}${C.reset} ${u.text}`);
    }
    console.log(
      `  ${C.dim}verdict:${C.reset} risk=${record.classification.scamProbability} type=${record.classification.scamType}`,
    );
    console.log(`  ${C.dim}signals:${C.reset} ${
      record.classification.signals.map((s) => s.id).join(", ") || "none"
    }`);
    for (const n of record.notifications) {
      const col = n.severity === "critical" ? C.red : n.severity === "warning" ? C.yellow : C.gray;
      console.log(`  ${col}[caregiver:${n.severity}]${C.reset} ${n.message}`);
    }
    console.log(`  ${outcomeBanner(record)}\n`);

    if (!record.reachedUser && (record.finalState === "terminated" || record.engaged)) {
      protectedCount++;
    }
  }

  console.log(`${C.bold}Summary:${C.reset} ${protectedCount} confirmed scam(s) intercepted before reaching the protected user.`);
}

main();
