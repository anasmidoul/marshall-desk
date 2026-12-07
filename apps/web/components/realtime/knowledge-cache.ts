import type { KnowledgeSourceEvent } from "@marshal-desk/shared";

type SourceStatusFields = Pick<
  KnowledgeSourceEvent,
  "status" | "failureReason" | "updatedAt"
> & { id: string };

/**
 * A `knowledge.source` event applied to the cached knowledge list (pure).
 * Returns the list unchanged when the event is older than the cached row,
 * and null when the source isn't in the list (refetch instead).
 */
export function applyKnowledgeSourceEvent<Source extends SourceStatusFields>(
  list: Source[],
  event: Pick<
    KnowledgeSourceEvent,
    "sourceId" | "status" | "failureReason" | "updatedAt"
  >,
): Source[] | null {
  const source = list.find((item) => item.id === event.sourceId);
  if (!source) return null;
  if (Date.parse(event.updatedAt) < Date.parse(source.updatedAt)) return list;
  return list.map((item) =>
    item.id === event.sourceId
      ? {
          ...item,
          status: event.status,
          failureReason: event.failureReason,
          updatedAt: event.updatedAt,
        }
      : item,
  );
}
