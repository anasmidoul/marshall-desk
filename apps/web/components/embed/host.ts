import {
  isHostMessage,
  MESSAGE_NAMESPACE,
  type HostMessage,
  type WidgetMessage,
} from "@/widget-loader/protocol";

// The embed iframe's side of the loader protocol (widget-loader/protocol.ts).

/** What the loader put in the iframe URL's hash. */
export type HostDetails = {
  /** The host page's origin; messages go only there. */
  hostOrigin?: string;
  pageUrl?: string;
  referrer?: string;
};

function originOf(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    const { origin } = new URL(value);
    return origin === "null" ? undefined : origin;
  } catch {
    return undefined;
  }
}

/** Reads the hash once, in the browser. */
export function readHostDetails(): HostDetails {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return {
    hostOrigin: originOf(params.get("host")),
    pageUrl: params.get("page") || undefined,
    referrer: params.get("ref") || undefined,
  };
}

type WithoutNamespace<T> = T extends unknown ? Omit<T, "ns"> : never;

/** Posts to the loader, only when embedded and only to the host origin. */
export function postToHost(
  host: HostDetails,
  message: WithoutNamespace<WidgetMessage>,
) {
  if (!host.hostOrigin || window.parent === window) return;
  window.parent.postMessage(
    { ns: MESSAGE_NAMESPACE, ...message } satisfies WidgetMessage,
    host.hostOrigin,
  );
}

/** Listens to the loader: only the parent window, only from the host origin. */
export function listenToHost(
  host: HostDetails,
  onMessage: (message: HostMessage) => void,
): () => void {
  const listener = (event: MessageEvent) => {
    if (
      !host.hostOrigin ||
      event.source !== window.parent ||
      event.origin !== host.hostOrigin ||
      !isHostMessage(event.data)
    ) {
      return;
    }
    onMessage(event.data);
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
