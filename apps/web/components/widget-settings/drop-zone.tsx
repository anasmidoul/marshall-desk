"use client";

import { UploadCloudIcon } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** A dashed target that takes dropped files or opens the file picker. */
export function DropZone({
  title,
  hint,
  accept,
  multiple = false,
  describedBy,
  onFiles,
  className,
}: {
  title: string;
  hint: string;
  accept: string;
  multiple?: boolean;
  /** The id of a message about the last attempt. */
  describedBy?: string;
  onFiles: (files: File[]) => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-describedby={describedBy}
        data-dragging={dragging || undefined}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          onFiles([...event.dataTransfer.files]);
        }}
        className={cn(
          "flex min-w-0 items-center gap-3 rounded-xl border border-dashed p-3 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-dragging:border-ring data-dragging:bg-muted",
          className,
        )}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-muted/50">
          <UploadCloudIcon className="size-4" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium">{title}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
      </button>
      <input
        ref={input}
        type="file"
        multiple={multiple}
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          // Let the same file be picked again after a removal.
          event.target.value = "";
        }}
      />
    </>
  );
}
