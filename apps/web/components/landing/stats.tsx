"use client";

import { useEffect, useRef, useState } from "react";

import type { Stat } from "./content";

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Footer metrics that count up once, when the row first scrolls into view. */
export function Stats({ items }: { items: Stat[] }) {
  const ref = useRef<HTMLDListElement>(null);
  const [values, setValues] = useState(() => items.map(() => 0));

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const timers: number[] = [];
    const frames: number[] = [];

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          setValues(items.map((item) => item.target));
          return;
        }

        items.forEach((item, index) => {
          const duration = 1500 + index * 80;
          timers.push(
            window.setTimeout(
              () => {
                const start = performance.now();
                const tick = (now: number) => {
                  const progress = Math.min(1, (now - start) / duration);
                  setValues((previous) => {
                    const next = [...previous];
                    next[index] = item.target * easeOutCubic(progress);
                    return next;
                  });
                  if (progress < 1) frames.push(requestAnimationFrame(tick));
                };
                frames.push(requestAnimationFrame(tick));
              },
              480 + index * 90,
            ),
          );
        });
      },
      { threshold: 0.25 },
    );

    observer.observe(element);
    return () => {
      observer.disconnect();
      timers.forEach((timer) => window.clearTimeout(timer));
      frames.forEach((frame) => cancelAnimationFrame(frame));
    };
  }, [items]);

  return (
    <dl
      ref={ref}
      className="relative z-1 grid w-full max-w-230 shrink-0 grid-cols-2 gap-x-4 gap-y-[clamp(14px,2.4vh,22px)] tablet:grid-cols-4"
    >
      {items.map((item, index) => (
        <div
          key={item.label}
          className="flex animate-reveal flex-col items-center gap-1 text-center motion-reduce:animate-none"
          style={{ animationDelay: `${0.5 + index * 0.08}s` }}
        >
          <span
            aria-hidden
            className="font-display text-[clamp(22px,3vw,33px)] leading-none text-ink-foreground"
          >
            {item.glyph}
          </span>
          <dt className="order-last text-[clamp(11px,1.2vw,12.5px)] text-ink-muted">
            {item.label}
          </dt>
          <dd className="text-[clamp(18px,2.2vw,26px)] font-medium tracking-[-0.025em] text-ink-foreground tabular-nums">
            {(values[index] ?? 0).toFixed(item.decimals)}
            {item.suffix}
          </dd>
        </div>
      ))}
    </dl>
  );
}
