"use client";

import { useSyncExternalStore } from "react";

const VIDEO_SRC =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260809_012548_ef22562c-c0ae-4816-ad9d-f8922af4e6a7.mp4";

/** Large viewport (Tailwind `lg`) without a reduced-motion preference. */
const LG_MOTION_QUERIES = [
  "(min-width: 64rem)",
  "(prefers-reduced-motion: reduce)",
] as const;

function subscribeLgMotion(onChange: () => void) {
  const lists = LG_MOTION_QUERIES.map((query) => window.matchMedia(query));
  for (const list of lists) list.addEventListener("change", onChange);
  return () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

function getLgMotionSnapshot() {
  const [lg, reducedMotion] = LG_MOTION_QUERIES.map(
    (query) => window.matchMedia(query).matches,
  );
  return Boolean(lg) && !reducedMotion;
}

function getServerSnapshot() {
  return false;
}

export type BackgroundVideoProps = {
  /**
   * `always` (default): the landing page's video, rendered on every viewport.
   * `lg-only`: the `<video>` mounts only at `lg` and up without reduced motion, so nothing downloads on phones.
   */
  mode?: "always" | "lg-only";
};

/** Full-bleed looping video on a black container. Decorative only. */
export function BackgroundVideo({ mode = "always" }: BackgroundVideoProps) {
  const lgMotion = useSyncExternalStore(
    subscribeLgMotion,
    getLgMotionSnapshot,
    getServerSnapshot,
  );
  const showVideo = mode === "always" || lgMotion;

  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden bg-ink">
      {showVideo ? (
        <video
          className="pointer-events-none absolute inset-0 size-full object-cover"
          autoPlay
          muted
          loop
          playsInline
        >
          <source src={VIDEO_SRC} type="video/mp4" />
        </video>
      ) : null}
    </div>
  );
}
