/**
 * ARIA props tying an input to its message: `aria-invalid` while it has an
 * error, and `aria-describedby` pointing at whichever element is rendered,
 * the error (`<id>-error`) or else the hint (`<id>-hint`), if any.
 * Give the `FieldError` / `FieldDescription` the matching id.
 */
export function describedBy(
  id: string,
  error: unknown,
  { hint = false }: { hint?: boolean } = {},
) {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  } as const;
}
