"use client";

import {
  CircleCheckIcon,
  CircleXIcon,
  FileTextIcon,
  LoaderCircleIcon,
  PencilIcon,
  PlusIcon,
  TextIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { DropZone } from "./drop-zone";
import {
  KNOWLEDGE_LIMITS,
  MOCK_PROCESSING_MS,
  type KnowledgeSource,
  type KnowledgeSourceStatus,
} from "./mock-data";
import { SettingsSection } from "./settings-section";
import { TextSourceDialog, type TextSourceValues } from "./text-source-dialog";

const FILE_EXTENSIONS = [".pdf", ".md", ".markdown", ".txt"];

type KnowledgeSectionProps = {
  sources: KnowledgeSource[];
  onSourcesChange: Dispatch<SetStateAction<KnowledgeSource[]>>;
};

type DialogState =
  { open: false } | { open: true; editing?: KnowledgeSource; key: number };

export function KnowledgeSection({
  sources,
  onSourcesChange,
}: KnowledgeSectionProps) {
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState>({ open: false });
  const now = useMockProcessing(sources, onSourcesChange);

  function addFiles(files: File[]) {
    const errors: string[] = [];
    const accepted: File[] = [];
    for (const file of files) {
      const extension = file.name
        .slice(file.name.lastIndexOf("."))
        .toLowerCase();
      if (!FILE_EXTENSIONS.includes(extension)) {
        errors.push(`${file.name}: use a PDF, Markdown or TXT file.`);
      } else if (file.size > KNOWLEDGE_LIMITS.knowledgeFileBytes) {
        errors.push(`${file.name}: files can be up to 10 MB.`);
      } else {
        accepted.push(file);
      }
    }
    setFileErrors(errors);
    if (accepted.length === 0) return;

    const startedAt = Date.now();
    onSourcesChange((current) => {
      let next = [...current];
      for (const file of accepted) {
        const source: KnowledgeSource = {
          id: crypto.randomUUID(),
          type: "file",
          title: file.name,
          size: file.size,
          addedAt: new Date(startedAt),
          status: "processing",
          processingStartedAt: startedAt,
        };
        // A file with the same name replaces the earlier one (PRD).
        const existing = next.findIndex(
          (item) => item.type === "file" && item.title === file.name,
        );
        if (existing === -1) next = [source, ...next];
        else next[existing] = { ...source, id: next[existing].id };
      }
      return next;
    });
  }

  function saveTextSource(values: TextSourceValues, editing?: KnowledgeSource) {
    const startedAt = Date.now();
    const fields = {
      title: values.title,
      text: values.text,
      size: values.text.length,
      status: "processing" as const,
      failureReason: undefined,
      processingStartedAt: startedAt,
    };
    onSourcesChange((current) =>
      editing
        ? current.map((item) =>
            item.id === editing.id ? { ...item, ...fields } : item,
          )
        : [
            {
              id: crypto.randomUUID(),
              type: "text",
              addedAt: new Date(startedAt),
              ...fields,
            },
            ...current,
          ],
    );
  }

  return (
    <SettingsSection
      id="widget-knowledge"
      title="Knowledge base"
      titleId="widget-knowledge-title"
      description="Your agent answers only from these sources. Changes apply right away."
      action={
        <Button
          variant="outline"
          size="lg"
          onClick={() => setDialog({ open: true, key: Date.now() })}
        >
          <PlusIcon data-icon="inline-start" />
          Add text source
        </Button>
      }
    >
      <div className="flex flex-col gap-2 p-(--card-spacing)">
        <DropZone
          title="Drop files here or choose them"
          hint="PDF, Markdown or TXT, up to 10 MB each."
          accept={[
            ...FILE_EXTENSIONS,
            "application/pdf",
            "text/markdown",
            "text/plain",
          ].join(",")}
          multiple
          onFiles={addFiles}
        />
        {fileErrors.length > 0 && (
          <FieldError>
            {fileErrors.length === 1 ? (
              fileErrors[0]
            ) : (
              <ul className="flex flex-col gap-1">
                {fileErrors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
          </FieldError>
        )}
      </div>

      {sources.length === 0 ? (
        <p className="border-t p-(--card-spacing) text-center text-muted-foreground">
          No knowledge sources yet. Add a file or a text source so your agent
          has something to answer from.
        </p>
      ) : (
        <ul
          aria-label="Knowledge sources"
          className="flex flex-col divide-y border-t"
        >
          {sources.map((source) => (
            <SourceRow
              key={source.id}
              source={source}
              now={now}
              onEdit={() =>
                setDialog({ open: true, editing: source, key: Date.now() })
              }
              onDelete={() =>
                onSourcesChange((current) =>
                  current.filter((item) => item.id !== source.id),
                )
              }
            />
          ))}
        </ul>
      )}

      {dialog.open && (
        <TextSourceDialog
          key={dialog.key}
          open
          onOpenChange={(open) => {
            if (!open) setDialog({ open: false });
          }}
          initial={
            dialog.editing
              ? { title: dialog.editing.title, text: dialog.editing.text ?? "" }
              : undefined
          }
          onSubmit={(values) => saveTextSource(values, dialog.editing)}
        />
      )}
    </SettingsSection>
  );
}

function SourceRow({
  source,
  now,
  onEdit,
  onDelete,
}: {
  source: KnowledgeSource;
  now: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const Icon = source.type === "file" ? FileTextIcon : TextIcon;
  const progress =
    source.status === "processing" && source.processingStartedAt
      ? Math.min(
          95,
          ((now - source.processingStartedAt) / MOCK_PROCESSING_MS) * 100,
        )
      : null;

  return (
    <li className="flex items-start gap-3 px-(--card-spacing) py-3">
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-4 text-muted-foreground" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate font-medium">{source.title}</p>
          <StatusBadge status={source.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          {describeSource(source, now)}
        </p>
        {source.status === "failed" && source.failureReason && (
          <p className="text-xs text-destructive">{source.failureReason}</p>
        )}
        {progress !== null && (
          <Progress
            value={progress}
            aria-label={`Processing ${source.title}`}
            className="mt-1 max-w-56"
          />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {source.type === "text" && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${source.title}`}
                  onClick={onEdit}
                />
              }
            >
              <PencilIcon />
            </TooltipTrigger>
            <TooltipContent>Edit</TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Delete ${source.title}`}
                onClick={onDelete}
              />
            }
          >
            <Trash2Icon />
          </TooltipTrigger>
          <TooltipContent>Delete</TooltipContent>
        </Tooltip>
      </div>
    </li>
  );
}

function StatusBadge({ status }: { status: KnowledgeSourceStatus }) {
  if (status === "processing") {
    return (
      <Badge variant="secondary">
        <LoaderCircleIcon
          data-icon="inline-start"
          className="animate-spin motion-reduce:animate-none"
          aria-hidden
        />
        Processing
      </Badge>
    );
  }
  if (status === "ready") {
    return (
      <Badge variant="success">
        <CircleCheckIcon data-icon="inline-start" aria-hidden />
        Ready
      </Badge>
    );
  }
  return (
    <Badge variant="destructive">
      <CircleXIcon data-icon="inline-start" aria-hidden />
      Failed
    </Badge>
  );
}

/** Simulates ingestion: Processing sources finish after MOCK_PROCESSING_MS. */
function useMockProcessing(
  sources: KnowledgeSource[],
  onSourcesChange: Dispatch<SetStateAction<KnowledgeSource[]>>,
) {
  const [now, setNow] = useState(() => Date.now());
  const processing = sources.some((source) => source.status === "processing");

  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => {
      const tick = Date.now();
      setNow(tick);
      onSourcesChange((current) => {
        const finished = current.some(
          (source) =>
            source.status === "processing" &&
            tick - (source.processingStartedAt ?? 0) >= MOCK_PROCESSING_MS,
        );
        if (!finished) return current;
        return current.map((source) =>
          source.status === "processing" &&
          tick - (source.processingStartedAt ?? 0) >= MOCK_PROCESSING_MS
            ? {
                ...source,
                processingStartedAt: undefined,
                // An empty file has nothing to index.
                ...(source.size === 0
                  ? {
                      status: "failed",
                      failureReason: "No readable text found",
                    }
                  : { status: "ready", failureReason: undefined }),
              }
            : source,
        );
      });
    }, 200);
    return () => clearInterval(timer);
  }, [processing, onSourcesChange]);

  return now;
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function describeSource(source: KnowledgeSource, now: number) {
  const kind =
    source.type === "text"
      ? "Text"
      : source.title.toLowerCase().endsWith(".pdf")
        ? "PDF"
        : source.title.toLowerCase().endsWith(".txt")
          ? "TXT"
          : "Markdown";
  const size =
    source.type === "text"
      ? `${source.size.toLocaleString("en")} characters`
      : formatBytes(source.size);
  return `${kind} · ${size} · Added ${formatAge(source.addedAt, now)}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAge(date: Date, now: number) {
  const minutes = Math.round((date.getTime() - now) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return relativeTime.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours > -24) return relativeTime.format(hours, "hour");
  return relativeTime.format(Math.round(hours / 24), "day");
}
