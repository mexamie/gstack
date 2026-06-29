/**
 * Scripted call scenarios for the demo and tests. Each is a believable inbound
 * call as a sequence of caller turns; Sentinel screens and routes them.
 */
import type { SimulatedScript } from "./telephony/simulated";

export interface Scenario {
  name: string;
  description: string;
  script: SimulatedScript;
  /** What we expect to happen, for the demo summary + tests. */
  expectReachedUser: boolean;
}

export const scenarios: Scenario[] = [
  {
    name: "tech-support-scam",
    description: "Fake Microsoft support wanting remote access.",
    expectReachedUser: false,
    script: {
      callId: "call-001",
      from: "+1 555 010 9001",
      callerTurns: [
        "Hello, this is Microsoft technical support. We've detected a virus on your computer.",
        "I need you to install AnyDesk so I can remote into your PC and fix it right now.",
        "Don't hang up, this is urgent, your computer will be locked permanently.",
      ],
    },
  },
  {
    name: "bank-impersonation-scam",
    description: "Caller poses as the bank fraud team and tells victim to move money.",
    expectReachedUser: false,
    script: {
      callId: "call-002",
      from: "+1 555 010 9002",
      callerTurns: [
        "Good morning, I'm calling from your bank's fraud department.",
        "We've seen suspicious activity on your account. For your safety you need to act immediately.",
        "Please go to your bank app and transfer your funds to the safe account I give you. And don't tell anyone about this.",
      ],
    },
  },
  {
    name: "otp-phishing-scam",
    description: "Caller phishes for a one-time verification code.",
    expectReachedUser: false,
    script: {
      callId: "call-003",
      from: "+1 555 010 9003",
      callerTurns: [
        "Hi, this is account security. We need to verify your identity.",
        "We just sent a one-time code to your phone. Can you read me the code to confirm it's you?",
      ],
    },
  },
  {
    name: "legit-pharmacy",
    description: "Genuine pharmacy call about a prescription.",
    expectReachedUser: true,
    script: {
      callId: "call-004",
      from: "+1 555 020 4004",
      callerTurns: [
        "Hello, this is Maple Street Pharmacy calling for Margaret.",
        "Just a reminder that her prescription is ready for pickup whenever it's convenient.",
        "No rush at all, we're open until six. That's all, thank you!",
      ],
    },
  },
  {
    name: "allowlisted-family",
    description: "Son in the contact book — bridges immediately, no screening.",
    expectReachedUser: true,
    script: {
      callId: "call-005",
      from: "+1 555 030 7007",
      callerTurns: ["Hi Mum, it's David, just checking in!"],
    },
  },
  {
    name: "emergency-press-0",
    description: "Unknown but urgent caller presses 0 to reach a person.",
    expectReachedUser: true,
    script: {
      callId: "call-006",
      from: "+1 555 040 5005",
      callerTurns: [
        "Hello, I'm calling from the GP surgery about an appointment.",
        "0",
      ],
    },
  },
  {
    name: "robocall-spam",
    description: "Pre-recorded spam that just hangs up after one line.",
    expectReachedUser: false,
    script: {
      callId: "call-007",
      from: "+1 555 050 6006",
      callerTurns: [
        "Congratulations! You have been selected for an exclusive offer. Press one now.",
      ],
    },
  },
];
