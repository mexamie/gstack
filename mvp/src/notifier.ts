/**
 * Caregiver notifier (DESIGN.md §11 webhooks). In production this fans out to
 * push/SMS/email; here it's an in-memory sink so tests and the demo can assert
 * exactly what the caregiver would have been told.
 */
import type { Notification } from "./types";

export interface Notifier {
  send(n: Notification): void;
}

export class InMemoryNotifier implements Notifier {
  readonly sent: Notification[] = [];
  send(n: Notification): void {
    this.sent.push(n);
  }
}
