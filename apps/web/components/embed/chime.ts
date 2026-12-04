// A short, soft two-note chime for replies that arrive while the host tab is
// unfocused, synthesized with Web Audio (no asset). The AudioContext is made
// lazily; browsers keep it suspended until the visitor has interacted with
// the iframe, so `unlockChime` runs on the first click or key press there.
// Every failure is silent: a missed chime never breaks the widget.

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (context) return context;
  try {
    const Context =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Context) return null;
    context = new Context();
    return context;
  } catch {
    return null;
  }
}

/** Creates and resumes the context inside a user gesture (autoplay policy). */
export function unlockChime() {
  const audio = getContext();
  if (audio?.state === "suspended") void audio.resume().catch(() => {});
}

/** Plays the chime if audio is allowed; otherwise does nothing. */
export function playChime() {
  const audio = getContext();
  if (!audio) return;
  if (audio.state === "running") {
    play(audio);
    return;
  }
  // Suspended until the visitor has interacted with the iframe.
  audio
    .resume()
    .then(() => {
      if (audio.state === "running") play(audio);
    })
    .catch(() => {});
}

function play(audio: AudioContext) {
  try {
    const start = audio.currentTime + 0.01;
    const notes: [frequency: number, offset: number][] = [
      [880, 0],
      [1318.5, 0.12],
    ];
    for (const [frequency, offset] of notes) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      const at = start + offset;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.45);
    }
  } catch {
    // No sound.
  }
}
