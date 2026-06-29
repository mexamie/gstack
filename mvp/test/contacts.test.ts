import { describe, expect, test } from "bun:test";
import { ContactBook, normalize } from "../src/contacts";

describe("contact book", () => {
  const book = new ContactBook([
    { number: "+1 (555) 030-7007", label: "David", trust: "allow" },
    { number: "+15550999999", label: "Scammer", trust: "block" },
  ]);

  test("normalizes formatting when matching numbers", () => {
    expect(normalize("+1 (555) 030-7007")).toBe("+15550307007");
    expect(book.trustOf("+1-555-030-7007")).toBe("allow");
  });

  test("resolves block trust", () => {
    expect(book.trustOf("+1 555 099 9999")).toBe("block");
  });

  test("unknown numbers default to unknown", () => {
    expect(book.trustOf("+1 555 111 2222")).toBe("unknown");
    expect(book.labelOf("+1 555 111 2222")).toBe("Unknown caller");
  });
});
