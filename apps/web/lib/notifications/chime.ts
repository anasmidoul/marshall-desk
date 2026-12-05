/**
 * A short, soft two-tone chime, synthesized with the Web Audio API (no audio
 * asset). The AudioContext is created lazily and resumed on each call;
 * browsers allow it after any user gesture on the page. When audio is
 * blocked or unsupported it stays silent.
 */

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (context) return context;
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  // Before any gesture Chrome refuses to start one (and warns in the console).
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
    return null;
  }
  try {
    context = new AudioContext();
  } catch {
    return null;
  }
  return context;
}

/** Two sine notes (E5 then A5), each with a quick attack and a soft decay. */
export async function playChime() {
  const ctx = audioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") await ctx.resume();
    if (ctx.state !== "running") return;
    const start = ctx.currentTime + 0.01;
    const notes: [frequency: number, offset: number][] = [
      [659.25, 0],
      [880, 0.14],
    ];
    for (const [frequency, offset] of notes) {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const at = start + offset;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.12, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.55);
    }
  } catch {
    // Blocked or interrupted: notifications still show without sound.
  }
}

/**
 * Lets the first user gesture on the page unlock audio, so a chime that
 * arrives later (tab in the background) can play.
 */
export function unlockAudioOnGesture(): () => void {
  const unlock = () => {
    const ctx = audioContext();
    if (ctx?.state === "suspended") void ctx.resume().catch(() => {});
  };
  const options = { capture: true, passive: true } as const;
  window.addEventListener("pointerdown", unlock, options);
  window.addEventListener("keydown", unlock, options);
  return () => {
    window.removeEventListener("pointerdown", unlock, options);
    window.removeEventListener("keydown", unlock, options);
  };
}
