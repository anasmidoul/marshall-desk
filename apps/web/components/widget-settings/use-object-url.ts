"use client";

import { useEffect, useState } from "react";

/**
 * An object URL for a locally picked file, revoked when the file changes or
 * the component unmounts. Created in an effect (not during render) so a page
 * that `cacheComponents` hides and shows again gets a fresh URL.
 */
export function useObjectUrl(file: File | null): string | null {
  const [entry, setEntry] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing with the browser's object URL store
    setEntry({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return file && entry?.file === file ? entry.url : null;
}
