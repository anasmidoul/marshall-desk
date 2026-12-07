// The postMessage protocol between the loader (/widget.js, on the host page)
// and the embed iframe (/embed/<widgetKey>). Shared by both builds; keep it
// free of imports so the loader stays tiny.
//
// Both sides check origin and source before reading a message:
// - the loader accepts only `event.origin === <script origin>` from
//   `iframe.contentWindow`, and posts with that origin as `targetOrigin`;
// - the iframe accepts only `event.source === window.parent` with the host
//   origin from its URL hash, and posts with that origin as `targetOrigin`.

export const MESSAGE_NAMESPACE = "marshaldesk";

export type WidgetPosition = "bottom-left" | "bottom-right";

/** Iframe → loader. */
export type WidgetMessage =
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /** The iframe has its config: place it in the right corner. */
      type: "ready";
      position: WidgetPosition;
    }
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /**
       * Size the iframe: `closed` fits the launcher, `open` the panel (full
       * screen on phones), `hidden` hides it (the site isn't allowed).
       */
      type: "layout";
      layout: "closed" | "open" | "hidden";
    }
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /** Unread replies, shown as "(N) title" while the host tab is unfocused. */
      type: "unread";
      count: number;
    }
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /**
       * The iframe's own window gained or lost focus. With focus inside the
       * iframe, the host window sees no event when the user switches to
       * another app: the loader re-reads the host's focus and answers with
       * `hostFocus`.
       */
      type: "focusChanged";
    };

/** Loader → iframe. */
export type HostMessage =
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /** Sent after `ready` and on every host resize. */
      type: "viewport";
      /** The open widget fills the screen. */
      phone: boolean;
    }
  | {
      ns: typeof MESSAGE_NAMESPACE;
      /**
       * Whether the host tab is visible and focused (focus inside the iframe
       * counts). Sent after `ready`, on every focus change of the host, and
       * after every `focusChanged`: the iframe can't see the host's focus
       * itself.
       */
      type: "hostFocus";
      focused: boolean;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isWidgetMessage(value: unknown): value is WidgetMessage {
  if (!isRecord(value) || value.ns !== MESSAGE_NAMESPACE) return false;
  switch (value.type) {
    case "ready":
      return (
        value.position === "bottom-left" || value.position === "bottom-right"
      );
    case "layout":
      return (
        value.layout === "closed" ||
        value.layout === "open" ||
        value.layout === "hidden"
      );
    case "unread":
      return (
        typeof value.count === "number" &&
        Number.isInteger(value.count) &&
        value.count >= 0
      );
    case "focusChanged":
      return true;
    default:
      return false;
  }
}

export function isHostMessage(value: unknown): value is HostMessage {
  if (!isRecord(value) || value.ns !== MESSAGE_NAMESPACE) return false;
  switch (value.type) {
    case "viewport":
      return typeof value.phone === "boolean";
    case "hostFocus":
      return typeof value.focused === "boolean";
    default:
      return false;
  }
}
