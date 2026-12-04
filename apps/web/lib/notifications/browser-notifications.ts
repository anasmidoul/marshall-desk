"use client";

import { useCallback, useSyncExternalStore } from "react";

/** "unsupported" when the browser has no Notification API (or not here, e.g. an insecure origin). */
export type NotificationAccess = NotificationPermission | "unsupported";

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

function supported() {
  return typeof window !== "undefined" && "Notification" in window;
}

function read(): NotificationAccess {
  return supported() ? Notification.permission : "unsupported";
}

let watching = false;
/** Hears changes made in the browser's site settings, where supported. */
function watchPermission() {
  if (watching || !supported() || !navigator.permissions) return;
  watching = true;
  navigator.permissions
    .query({ name: "notifications" })
    .then((status) => {
      status.addEventListener("change", notify);
    })
    .catch(() => {});
}

function subscribe(listener: () => void) {
  watchPermission();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The browser-notification permission, and a request that must only run
 * from a click on an explicit control (never on load).
 */
export function useNotificationAccess() {
  const access = useSyncExternalStore(subscribe, read, () => "unsupported");
  const request = useCallback(async () => {
    if (!supported()) return;
    try {
      await Notification.requestPermission();
    } catch {
      // Older Safari: callback form only. The permission stays as it was.
    }
    notify();
  }, []);
  return [access, request] as const;
}

/** Shows a notification when allowed; does nothing otherwise. */
export function showBrowserNotification({
  title,
  body,
  tag,
  onClick,
}: {
  title: string;
  body: string;
  /** One notification per conversation: a newer one replaces it. */
  tag: string;
  onClick: () => void;
}) {
  if (read() !== "granted") return;
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      window.focus();
      onClick();
      notification.close();
    };
  } catch {
    // Android Chrome allows only service-worker notifications.
  }
}
