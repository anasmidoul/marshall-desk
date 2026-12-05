// The widget loader, served as /widget.js and built by esbuild into
// public/widget.js (`pnpm build:widget`; runs before `dev` and `build`).
//
// A business installs it with
//   <script src="<APP_URL>/widget.js" data-widget="<widgetKey>" async></script>
// and it adds one iframe pointing at <APP_URL>/embed/<widgetKey>. Everything
// the widget shows lives in that iframe; this file only places and sizes it.
//
// Rules for running on someone else's page: no globals (esbuild wraps it in an
// IIFE), no CSS outside the iframe's own inline styles, and postMessage only
// with the iframe's exact origin and window. The protocol is in ./protocol.ts.

import {
  isWidgetMessage,
  MESSAGE_NAMESPACE,
  type HostMessage,
  type WidgetPosition,
} from "./protocol";

/** Marks the iframe so a second copy of the script does nothing. */
const IFRAME_ATTRIBUTE = "data-marshaldesk-widget";

/** The launcher (56 px) plus 20 px around it. */
const CLOSED_SIZE = 96;
// 360 px panel, 20 px to the page edge, 40 px for its shadow on the inner side.
const OPEN_WIDTH = 420;
const OPEN_MAX_HEIGHT = 720;
/** At or below this viewport width, the open widget fills the screen. */
const PHONE_MAX_WIDTH = 480;

type Layout = "closed" | "open" | "hidden";

function findScript(): HTMLScriptElement | null {
  const current = document.currentScript;
  if (current instanceof HTMLScriptElement && current.dataset.widget) {
    return current;
  }
  // `async` scripts run with currentScript set too, but not every embedder
  // keeps the attribute order or loads it the documented way.
  return document.querySelector<HTMLScriptElement>(
    'script[data-widget][src*="/widget.js"]',
  );
}

function start() {
  const script = findScript();
  const widgetKey = script?.dataset.widget;
  if (!script || !widgetKey) return;

  let scriptOrigin: string;
  try {
    scriptOrigin = new URL(script.src).origin;
  } catch {
    return;
  }

  const mount = () => {
    if (document.querySelector(`iframe[${IFRAME_ATTRIBUTE}]`)) return;
    createWidget(scriptOrigin, widgetKey);
  };

  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
}

function createWidget(origin: string, widgetKey: string) {
  const iframe = document.createElement("iframe");
  let layout: Layout = "closed";
  let position: WidgetPosition = "bottom-right";

  // Host details travel in the hash: it never reaches servers or their logs.
  const hash = new URLSearchParams({
    host: location.origin,
    page: location.href,
    ref: document.referrer,
  });
  iframe.src = `${origin}/embed/${encodeURIComponent(widgetKey)}#${hash}`;
  iframe.title = "Messages";
  iframe.setAttribute(IFRAME_ATTRIBUTE, "");

  const isPhone = () => window.innerWidth <= PHONE_MAX_WIDTH;

  const render = () => {
    const side = position === "bottom-left" ? "left" : "right";
    const base = [
      "position:fixed",
      "z-index:2147483000",
      "border:0",
      "margin:0",
      "padding:0",
      "max-width:none",
      "max-height:none",
      "background:transparent",
      "color-scheme:normal",
      "box-shadow:none",
      "opacity:1",
      "visibility:visible",
    ];
    let box: string[];
    if (layout === "hidden") {
      box = ["display:none"];
    } else if (layout === "open" && isPhone()) {
      box = [
        "display:block",
        "top:0",
        "left:0",
        "right:auto",
        "bottom:auto",
        "width:100%",
        "height:100%",
        "height:100dvh",
      ];
    } else {
      const open = layout === "open";
      const width = open ? OPEN_WIDTH : CLOSED_SIZE;
      const height = open
        ? Math.min(OPEN_MAX_HEIGHT, window.innerHeight)
        : CLOSED_SIZE;
      box = [
        "display:block",
        "top:auto",
        "bottom:0",
        `${side}:0`,
        `${side === "left" ? "right" : "left"}:auto`,
        `width:${Math.min(width, window.innerWidth)}px`,
        `height:${height}px`,
      ];
    }
    iframe.style.cssText = [...base, ...box]
      .map((rule) => `${rule}!important`)
      .join(";");
  };

  const post = (message: HostMessage) => {
    iframe.contentWindow?.postMessage(message, origin);
  };
  const postViewport = () =>
    post({ ns: MESSAGE_NAMESPACE, type: "viewport", phone: isPhone() });

  // The host tab's focus, which the iframe can't see (it drives the widget's
  // sound), and the unread count in the tab title (PRD: while the tab is
  // unfocused). Focus inside the iframe counts as focused.
  const isFocused = () =>
    document.visibilityState === "visible" && document.hasFocus();
  let focused = isFocused();
  const postFocus = () =>
    post({ ns: MESSAGE_NAMESPACE, type: "hostFocus", focused });

  // The badge is a "(N) " prefix on the page's *current* title: a single-page
  // app may retitle itself meanwhile, so the prefix is added to and stripped
  // from whatever the title is now, never restored from a saved copy.
  let unread = 0;
  let badged = false;
  const stripBadge = (title: string) => title.replace(/^\(\d+\) /, "");
  const setTitle = (title: string) => {
    if (document.title !== title) document.title = title;
  };
  const showUnread = () => {
    if (unread > 0 && !focused) {
      setTitle(
        `(${unread}) ${badged ? stripBadge(document.title) : document.title}`,
      );
      badged = true;
    } else if (badged) {
      setTitle(stripBadge(document.title));
      badged = false;
    }
  };

  /** `always`: answer with hostFocus even when nothing changed. */
  const syncFocus = (always = false) => {
    // Moving focus into the iframe blurs this window first: read hasFocus()
    // once focus has settled.
    setTimeout(() => {
      const now = isFocused();
      const changed = now !== focused;
      focused = now;
      if (focused) unread = 0;
      showUnread();
      if (changed || always) postFocus();
    }, 0);
  };
  const onHostFocusEvent = () => syncFocus();
  window.addEventListener("focus", onHostFocusEvent);
  window.addEventListener("blur", onHostFocusEvent);
  document.addEventListener("visibilitychange", onHostFocusEvent);

  window.addEventListener("message", (event) => {
    if (event.origin !== origin || event.source !== iframe.contentWindow) {
      return;
    }
    const message = event.data;
    if (!isWidgetMessage(message)) return;
    switch (message.type) {
      case "ready":
        position = message.position;
        render();
        postViewport();
        postFocus();
        break;
      case "layout":
        layout = message.layout;
        render();
        break;
      case "unread":
        // Counted only while the tab is unfocused; refocusing clears it.
        unread = focused ? 0 : message.count;
        showUnread();
        break;
      case "focusChanged":
        syncFocus(true);
        break;
    }
  });

  window.addEventListener("resize", () => {
    render();
    postViewport();
  });

  render();
  document.body.appendChild(iframe);
}

start();
