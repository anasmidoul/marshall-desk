import { createAvatar } from "@dicebear/core";
import * as glass from "@dicebear/glass";

/**
 * A generated avatar (DiceBear `glass`) as a data URI, for anyone without an
 * uploaded photo. The same seed always gives the same colors and shapes. Made
 * locally: no request leaves the browser. `tinted` leaves the background out,
 * so the element behind colors it (`bg-agent-avatar`).
 */
export function generatedAvatar(
  seed: string,
  { tinted = false }: { tinted?: boolean } = {},
): string {
  return createAvatar(glass, {
    seed,
    ...(tinted && { backgroundColor: ["transparent"] }),
  }).toDataUri();
}
