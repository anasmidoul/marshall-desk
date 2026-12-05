import { ORPCError } from "@orpc/client";

import {
  setVisitorToken,
  setVisitorTokenRefresher,
  widgetClient,
} from "@/lib/orpc/widget-client";

import type { HostDetails } from "./host";

// The visitor's session inside the embed iframe: the long-term visitor key
// (local storage, falling back to memory where storage is blocked or
// partitioned away), exchanged through `widget.session` for a short-lived
// JWT kept in memory and refreshed a minute before it expires.

export type VisitorSessionState =
  | { status: "connecting" }
  | {
      status: "ready";
      visitorId: string;
      /** From the token's `wid`: names the conversation room. */
      workspaceId: string;
      conversationId: string | null;
    }
  /** The site isn't an allowed domain, or the widget is gone: show nothing. */
  | { status: "refused" }
  | { status: "error" };

const REFRESH_BEFORE_MS = 60_000;
const MIN_REFRESH_DELAY_MS = 5_000;
/** A realtime (re)connect gets a token valid for at least this long. */
const REALTIME_MIN_VALIDITY_MS = 120_000;

type VisitorToken = { token: string; expiresAt: string };

/**
 * Reads the workspace ID (`wid`) out of a visitor JWT's payload. Unverified:
 * the browser only needs it to name its room; the Worker checks the token.
 */
function readWorkspaceId(token: string): string | undefined {
  try {
    const payload = token.split(".")[1];
    if (!payload) return undefined;
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const { wid } = JSON.parse(json) as { wid?: unknown };
    return typeof wid === "string" && wid !== "" ? wid : undefined;
  } catch {
    return undefined;
  }
}

const memoryStorage = new Map<string, string>();

function readKey(name: string): string | undefined {
  try {
    const value = window.localStorage.getItem(name);
    if (value) return value;
  } catch {
    // Blocked storage: fall through to memory.
  }
  return memoryStorage.get(name);
}

function writeKey(name: string, value: string) {
  memoryStorage.set(name, value);
  try {
    window.localStorage.setItem(name, value);
  } catch {
    // Memory only: the visitor starts fresh on the next page load.
  }
}

export type VisitorSessionOptions = {
  widgetKey: string;
  /** Origin of the embed page's Referer, read by the server when it rendered. */
  referrerOrigin?: string;
  host: HostDetails;
};

export class VisitorSession {
  private state: VisitorSessionState = { status: "connecting" };
  private readonly listeners = new Set<() => void>();
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | null = null;
  private token: VisitorToken | null = null;
  private readonly storageKey: string;

  constructor(private readonly options: VisitorSessionOptions) {
    this.storageKey = `marshaldesk:visitor:${options.widgetKey}`;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.state;

  private set(state: VisitorSessionState) {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** Starts (or retries) the session; concurrent calls share one request. */
  connect = (): Promise<void> => {
    this.inFlight ??= this.exchange().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  };

  /**
   * The visitor JWT for a realtime (re)connect, refreshed first when it
   * expires within two minutes. Rejects with an Error (partysocket needs one).
   */
  getRealtimeToken = async (): Promise<string> => {
    const expiresSoon = (token: VisitorToken | null) =>
      !token ||
      Date.parse(token.expiresAt) - Date.now() < REALTIME_MIN_VALIDITY_MS;
    if (expiresSoon(this.token)) await this.connect();
    const token = this.token;
    if (!token || Date.parse(token.expiresAt) <= Date.now()) {
      throw new Error("No visitor session for realtime.");
    }
    return token.token;
  };

  /** A new conversation started (the server reissued the token for it). */
  setConversation(conversationId: string, token: VisitorToken) {
    this.applyToken(token);
    if (this.state.status === "ready") {
      this.set({ ...this.state, conversationId });
    }
  }

  private applyToken(token: VisitorToken) {
    this.token = token;
    setVisitorToken(token);
    clearTimeout(this.refreshTimer);
    const delay = Math.max(
      MIN_REFRESH_DELAY_MS,
      Date.parse(token.expiresAt) - Date.now() - REFRESH_BEFORE_MS,
    );
    this.refreshTimer = setTimeout(() => {
      void this.connect().catch(() => {});
    }, delay);
  }

  private async exchange() {
    const { widgetKey, referrerOrigin, host } = this.options;
    try {
      const session = await widgetClient.widget.session({
        widgetKey,
        visitorKey: readKey(this.storageKey),
        hostOrigin: host.hostOrigin,
        referrerOrigin,
        details: {
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          language: navigator.language,
          pageUrl: host.pageUrl?.slice(0, 2000),
          referrer: host.referrer?.slice(0, 2000),
        },
      });
      const workspaceId = readWorkspaceId(session.token);
      if (!workspaceId) throw new Error("The visitor token has no workspace.");
      writeKey(this.storageKey, session.visitorKey);
      this.applyToken(session);
      setVisitorTokenRefresher(this.connect);
      this.set({
        status: "ready",
        visitorId: session.visitorId,
        workspaceId,
        conversationId: session.conversationId,
      });
    } catch (error) {
      if (
        error instanceof ORPCError &&
        (error.code === "ORIGIN_NOT_ALLOWED" ||
          error.code === "WIDGET_NOT_FOUND")
      ) {
        this.token = null;
        setVisitorToken(null);
        setVisitorTokenRefresher(null);
        this.set({ status: "refused" });
        return;
      }
      // A refresh that fails keeps the current token until it expires.
      if (this.state.status !== "ready") this.set({ status: "error" });
      throw error;
    }
  }
}
