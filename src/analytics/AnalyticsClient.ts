/**
 * AnalyticsClient.ts — collects research events and delivers them to the
 * analytics server (CLAUDE.md Section 11).
 *
 *  1. `track()` adds an event to a queue. Every event gets the common fields:
 *     a random eventId, sessionId, participantCode, ts and isReplay.
 *  2. Every 5 seconds the queue is sent in one batch (POST /api/events).
 *     Delivered events leave the queue; if the server cannot be reached they
 *     stay and are tried again next time.
 *  3. The queue is also kept in the browser's localStorage. So nothing is
 *     lost if the tab is closed, the internet drops, or no server is set up
 *     at all: the events stay on the computer, are sent on the next visit,
 *     and the researcher can download them from the THANKS screen.
 *  4. When the page is closing, the queue is sent with `navigator.sendBeacon`,
 *     which the browser delivers even after the tab has gone. The events stay
 *     in storage too; if they arrive twice, the server keeps one copy (it
 *     recognises them by eventId).
 *
 * Privacy: nothing is recorded before consent, and only the participant's name
 * and a random session ID identify anyone.
 *
 * Everything the client touches (network, storage, clock) is passed in, so the
 * unit tests can check it without a browser or a server.
 */
import type { AnalyticsEvent, EventFields, EventName } from "./events";

/** The few storage functions needed; `window.localStorage` fits. */
export interface AnalyticsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface AnalyticsOptions {
  /** Base address of the server, e.g. "https://saerg-api.onrender.com". Empty = keep events locally. */
  apiUrl: string;
  storage?: AnalyticsStorage;
  fetch?: typeof fetch;
  /** `navigator.sendBeacon`, used when the page is closing. */
  sendBeacon?: (url: string, data: Blob) => boolean;
  /** True after "Play again" (read every time an event is made). */
  isReplay?: () => boolean;
  now?: () => Date;
  newId?: () => string;
}

/** Where the not-yet-delivered events are kept between visits. */
export const STORAGE_KEY = "saerg.analytics.unsent";
/** How often the queue is sent. */
export const FLUSH_INTERVAL_MS = 5000;
/** Most events per request (the server accepts up to 200). */
const BATCH_SIZE = 100;
/** A beacon may carry about 64 KB; stay well under it. */
const BEACON_MAX_BYTES = 60_000;
/** Never keep more than this many events on one computer. */
const MAX_STORED = 5000;

/** How things stand with the server, for the researcher. */
export type DeliveryStatus = "no-server" | "waiting" | "delivered" | "unreachable";

export class AnalyticsClient {
  private readonly endpoint: string;
  private readonly storage?: AnalyticsStorage;
  private readonly fetchFn?: typeof fetch;
  private readonly sendBeacon?: (url: string, data: Blob) => boolean;
  private readonly isReplay: () => boolean;
  private readonly now: () => Date;
  private readonly newId: () => string;

  private sessionId = "";
  private participantCode = "";
  /** Events not yet confirmed by the server (from this visit and earlier ones). */
  private queue: AnalyticsEvent[] = [];
  /** Every event of this visit, delivered or not (for the researcher's download). */
  private readonly thisVisit: AnalyticsEvent[] = [];
  private sending = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private deliveryStatus: DeliveryStatus;

  constructor(options: AnalyticsOptions) {
    this.endpoint = options.apiUrl ? `${options.apiUrl.replace(/\/+$/, "")}/api/events` : "";
    this.storage = options.storage;
    this.fetchFn = options.fetch;
    this.sendBeacon = options.sendBeacon;
    this.isReplay = options.isReplay ?? (() => false);
    this.now = options.now ?? (() => new Date());
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.deliveryStatus = this.endpoint ? "waiting" : "no-server";
    this.queue = this.load();
  }

  // ------------------------------------------------------------- reading

  /** Events waiting to be delivered. */
  get unsent(): readonly AnalyticsEvent[] {
    return this.queue;
  }

  /** Every event recorded during this visit. */
  get visitEvents(): readonly AnalyticsEvent[] {
    return this.thisVisit;
  }

  get status(): DeliveryStatus {
    return this.deliveryStatus;
  }

  /** True once consent has been given and events are being recorded. */
  get isRecording(): boolean {
    return this.sessionId !== "";
  }

  // ------------------------------------------------------------ recording

  /** Called when the participant consents. Until then nothing is recorded. */
  setIdentity(sessionId: string, participantCode: string): void {
    this.sessionId = sessionId;
    this.participantCode = participantCode;
  }

  /** Records one event. Ignored before consent. */
  track<Name extends EventName>(event: Name, fields: EventFields[Name]): void {
    if (!this.isRecording) {
      return;
    }
    const record = {
      eventId: this.newId(),
      event,
      sessionId: this.sessionId,
      participantCode: this.participantCode,
      ts: this.now().toISOString(),
      isReplay: this.isReplay(),
      ...fields,
    } as AnalyticsEvent;
    this.queue.push(record);
    this.thisVisit.push(record);
    this.save();
  }

  // ------------------------------------------------------------- delivery

  /** Sends the queue every 5 seconds. */
  start(intervalMs = FLUSH_INTERVAL_MS): void {
    if (!this.timer && this.endpoint) {
      this.timer = setInterval(() => void this.flush(), intervalMs);
      void this.flush(); // events left over from an earlier visit go straight away
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Sends waiting events (in batches) and forgets the ones the server confirms. */
  async flush(): Promise<void> {
    if (!this.endpoint || !this.fetchFn || this.sending || this.queue.length === 0) {
      return;
    }
    this.sending = true;
    try {
      while (this.queue.length > 0) {
        const batch = this.queue.slice(0, BATCH_SIZE);
        const response = await this.fetchFn(this.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events: batch }),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        // The server stores every valid event and reports invalid ones; either way
        // the batch is done with (an invalid event would never become valid).
        const sent = new Set(batch.map((event) => event.eventId));
        this.queue = this.queue.filter((event) => !sent.has(event.eventId));
        this.save();
        this.deliveryStatus = "delivered";
      }
    } catch (error) {
      if (this.deliveryStatus !== "unreachable") {
        console.warn(
          "[SAERG] Analytics server unreachable; events are kept on this computer.",
          error,
        );
      }
      this.deliveryStatus = "unreachable";
    } finally {
      this.sending = false;
    }
  }

  /**
   * The page is closing: hand the queue to the browser to deliver in the
   * background. The events also stay in storage, in case the beacon is lost.
   */
  flushOnExit(): void {
    this.save();
    if (!this.endpoint || !this.sendBeacon || this.queue.length === 0) {
      return;
    }
    let batch: AnalyticsEvent[] = [];
    const send = (): void => {
      if (batch.length > 0) {
        const body = JSON.stringify({ events: batch });
        // Browsers only allow plain text in a beacon without asking the server first.
        this.sendBeacon?.(this.endpoint, new Blob([body], { type: "text/plain" }));
        batch = [];
      }
    };
    for (const event of this.queue) {
      const size = JSON.stringify({ events: [...batch, event] }).length;
      if (size > BEACON_MAX_BYTES || batch.length >= BATCH_SIZE) {
        send();
      }
      batch.push(event);
    }
    send();
  }

  /** Everything a researcher needs to recover this computer's data as one JSON object. */
  exportData(): object {
    // Events of this visit, plus any that never reached the server, each listed once.
    const byId = new Map<string, AnalyticsEvent>();
    [...this.thisVisit, ...this.queue].forEach((event) => byId.set(event.eventId, event));
    return {
      exportedAt: this.now().toISOString(),
      serverConfigured: this.endpoint !== "",
      deliveryStatus: this.deliveryStatus,
      unsentCount: this.queue.length,
      events: [...byId.values()].sort((a, b) => a.ts.localeCompare(b.ts)),
    };
  }

  // ------------------------------------------------------------- storage

  private load(): AnalyticsEvent[] {
    try {
      const saved = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    try {
      // Oldest events are dropped first if a lab computer ever collects too many.
      this.queue = this.queue.slice(-MAX_STORED);
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.queue));
    } catch {
      // Storage full or blocked (private browsing): delivery by network still works.
    }
  }
}
