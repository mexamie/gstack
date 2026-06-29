/**
 * Contact book: resolves a calling number to a trust level. This is the first,
 * cheapest gate — allowlisted callers bridge immediately and never get screened;
 * blocklisted callers never reach the human; emergency contacts (hospital, GP,
 * care service) always bridge and are exempt from engagement.
 */
import type { TrustLevel } from "./types";

export interface Contact {
  number: string;
  label: string;
  trust: TrustLevel;
}

export class ContactBook {
  private byNumber = new Map<string, Contact>();

  constructor(contacts: Contact[] = []) {
    for (const c of contacts) this.add(c);
  }

  add(contact: Contact): void {
    this.byNumber.set(normalize(contact.number), contact);
  }

  get(number: string): Contact | undefined {
    return this.byNumber.get(normalize(number));
  }

  /** Resolve trust, defaulting to "unknown" for numbers we've never seen. */
  trustOf(number: string): TrustLevel {
    return this.get(number)?.trust ?? "unknown";
  }

  labelOf(number: string): string {
    return this.get(number)?.label ?? "Unknown caller";
  }
}

/** Strip formatting so "+1 (555) 010-1234" and "15550101234" compare equal. */
export function normalize(number: string): string {
  return number.replace(/[^\d+]/g, "");
}
