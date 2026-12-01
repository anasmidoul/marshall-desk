const VIDEO_SRC =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260809_012548_ef22562c-c0ae-4816-ad9d-f8922af4e6a7.mp4";

/** Full-bleed looping video behind the landing page. Decorative only. */
export function BackgroundVideo() {
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden bg-ink">
      <video
        className="pointer-events-none absolute inset-0 size-full object-cover"
        autoPlay
        muted
        loop
        playsInline
      >
        <source src={VIDEO_SRC} type="video/mp4" />
      </video>
    </div>
  );
}
