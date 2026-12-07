"use client";

import type { KnowledgeSourceData } from "@marshal-desk/contract";
import {
  CircleCheckIcon,
  CircleXIcon,
  EyeIcon,
  LoaderCircleIcon,
  PencilIcon,
  PlusIcon,
  TextIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SourceViewerDialog } from "@/components/knowledge/source-viewer-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useChangedSinceMount } from "@/hooks/use-arrivals";

import { DropZone } from "./drop-zone";
import { SettingsSection } from "./settings-section";
import { TextSourceDialog, type TextSourceValues } from "./text-source-dialog";
import {
  fileProblem,
  knowledgeErrorMessage,
  useKnowledgeSources,
  type PendingUpload,
} from "./use-knowledge-sources";

type KnowledgeSourceStatus = KnowledgeSourceData["status"];

const FILE_EXTENSIONS = [".pdf", ".md", ".markdown", ".txt"];

type DialogState =
  | { open: false }
  | {
      open: true;
      key: number;
      /** Set when editing: the source and its stored title and text. */
      editing?: { id: string; values: TextSourceValues };
    };

/**
 * The knowledge base: files upload straight to the bucket, text sources are
 * saved through the API, and every change is in Postgres before the list
 * shows it (deletes show at once and come back if refused).
 */
export function KnowledgeSection() {
  const knowledge = useKnowledgeSources();
  const [errors, setErrors] = useState<string[]>([]);
  const [dialog, setDialog] = useState<DialogState>({ open: false });
  const [loadingText, setLoadingText] = useState<string | null>(null);
  // The source open in the viewer.
  const [viewing, setViewing] = useState<{ id: string; title: string } | null>(
    null,
  );
  const now = useNow();
  // Remounts the dialog per open, so it starts from fresh values.
  const dialogCount = useRef(0);
  const nextKey = () => ++dialogCount.current;

  async function addFiles(files: File[]) {
    const problems: string[] = [];
    const accepted: File[] = [];
    for (const file of files) {
      const problem = fileProblem(file);
      if (problem) problems.push(`${file.name}: ${problem}`);
      else accepted.push(file);
    }
    setErrors(problems);
    const results = await Promise.all(
      accepted.map(async (file) => {
        const error = await knowledge.upload(file);
        return error && `${file.name}: ${error}`;
      }),
    );
    const failed = results.filter((error): error is string => Boolean(error));
    if (failed.length > 0) setErrors((current) => [...current, ...failed]);
  }

  async function edit(source: KnowledgeSourceData) {
    if (loadingText) return;
    setLoadingText(source.id);
    setErrors([]);
    try {
      const values = await knowledge.loadText(source.id);
      setDialog({
        open: true,
        key: nextKey(),
        editing: { id: source.id, values },
      });
    } catch (error) {
      setErrors([`${source.title}: ${knowledgeErrorMessage(error)}`]);
    } finally {
      setLoadingText(null);
    }
  }

  async function remove(source: KnowledgeSourceData) {
    setErrors([]);
    const error = await knowledge.remove(source.id);
    if (error) setErrors([`Couldn't delete ${source.title}: ${error}`]);
  }

  const empty =
    knowledge.sources.length === 0 && knowledge.uploads.length === 0;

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
          onClick={() => setDialog({ open: true, key: nextKey() })}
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
          onFiles={(files) => void addFiles(files)}
        />
        {errors.length > 0 && (
          <FieldError role="alert">
            {errors.length === 1 ? (
              errors[0]
            ) : (
              <ul className="flex flex-col gap-1">
                {errors.map((error) => (
                  <li key={error}>{error}</li>
                ))}
              </ul>
            )}
          </FieldError>
        )}
      </div>

      {empty ? (
        <p className="border-t p-(--card-spacing) text-center text-muted-foreground">
          No knowledge sources yet. Add a file or a text source so your agent
          has something to answer from.
        </p>
      ) : (
        <ul
          aria-label="Knowledge sources"
          className="flex flex-col divide-y border-t"
        >
          {knowledge.uploads.map((upload) => (
            <UploadRow key={upload.id} upload={upload} />
          ))}
          {knowledge.sources.map((source) => (
            <SourceRow
              key={source.id}
              source={source}
              now={now}
              loadingText={loadingText === source.id}
              onView={() => setViewing({ id: source.id, title: source.title })}
              onEdit={() => void edit(source)}
              onDelete={() => void remove(source)}
            />
          ))}
        </ul>
      )}

      <SourceViewerDialog
        sourceId={viewing?.id ?? null}
        title={viewing?.title}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
      />

      {dialog.open && (
        <TextSourceDialog
          key={dialog.key}
          open
          onOpenChange={(open) => {
            if (!open) setDialog({ open: false });
          }}
          initial={dialog.editing?.values}
          onSubmit={(values) => knowledge.saveText(values, dialog.editing?.id)}
        />
      )}
    </SettingsSection>
  );
}

function UploadRow({ upload }: { upload: PendingUpload }) {
  return (
    <li className="flex items-start gap-3 px-(--card-spacing) py-3">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        <UploadIcon className="size-4 text-muted-foreground" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate font-medium">{upload.fileName}</p>
          <Badge variant="secondary">
            <Spinner data-icon="inline-start" aria-hidden />
            Uploading
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {fileKind(upload.fileName)} · {formatBytes(upload.size)}
        </p>
      </div>
    </li>
  );
}

function SourceRow({
  source,
  now,
  loadingText,
  onView,
  onEdit,
  onDelete,
}: {
  source: KnowledgeSourceData;
  now: number;
  loadingText: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex items-start gap-3 px-(--card-spacing) py-3">
      <TypeTile source={source} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Button
            variant="quiet-link"
            size="text"
            className="min-w-0 justify-start"
            onClick={onView}
          >
            <span className="truncate">{source.title}</span>
          </Button>
          <StatusBadge status={source.status} />
        </div>
        <p className="text-xs text-muted-foreground">
          {describeSource(source, now)}
        </p>
        {source.status === "failed" && source.failureReason && (
          <p className="text-xs text-destructive">{source.failureReason}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`View ${source.title}`}
                onClick={onView}
              />
            }
          >
            <EyeIcon />
          </TooltipTrigger>
          <TooltipContent>View passages</TooltipContent>
        </Tooltip>
        {source.type === "text" && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${source.title}`}
                  disabled={loadingText}
                  onClick={onEdit}
                />
              }
            >
              {loadingText ? <Spinner /> : <PencilIcon />}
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

/** The source's type at a glance: its extension, or a text icon for text sources. */
function TypeTile({ source }: { source: KnowledgeSourceData }) {
  return (
    <span
      aria-hidden
      className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-mono text-[0.625rem] font-semibold tracking-wide text-muted-foreground"
    >
      {source.type === "text" ? (
        <TextIcon className="size-4" />
      ) : (
        fileExtension(source.title)
      )}
    </span>
  );
}

function fileExtension(fileName: string) {
  const name = fileName.toLowerCase();
  if (name.endsWith(".pdf")) return "PDF";
  if (name.endsWith(".txt")) return "TXT";
  return "MD";
}

/** The status, swapping in place when it changes in front of the owner. */
function StatusBadge({ status }: { status: KnowledgeSourceStatus }) {
  const changed = useChangedSinceMount(status);
  return (
    <span key={status} data-swapped={changed || undefined} className="flex">
      <StatusBadgeLabel status={status} />
    </span>
  );
}

function StatusBadgeLabel({ status }: { status: KnowledgeSourceStatus }) {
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

/** The current time, refreshed every minute for "Added … ago". */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function fileKind(fileName: string) {
  const name = fileName.toLowerCase();
  if (name.endsWith(".pdf")) return "PDF";
  if (name.endsWith(".txt")) return "TXT";
  return "Markdown";
}

function describeSource(source: KnowledgeSourceData, now: number) {
  const kind = source.type === "text" ? "Text" : fileKind(source.title);
  const size =
    source.type === "text"
      ? `${source.size.toLocaleString("en")} characters`
      : formatBytes(source.size);
  return `${kind} · ${size} · Added ${formatAge(new Date(source.createdAt), now)}`;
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
