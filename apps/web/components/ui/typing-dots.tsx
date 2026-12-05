import { cn } from "@/lib/utils";

/**
 * Three dots that pulse in turn, for "someone is typing" bubbles. Decorative:
 * pair it with a screen-reader label. Still under reduced motion.
 */
export function TypingDots({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("flex h-5 items-center gap-1 px-0.5", className)}
    >
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          className="size-2 animate-typing-dot rounded-full bg-current opacity-35 motion-reduce:animate-none motion-reduce:opacity-60"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
}
