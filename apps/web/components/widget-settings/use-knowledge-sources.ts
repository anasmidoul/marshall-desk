"use client";

import {
  KNOWLEDGE_LIMITS,
  knowledgeFileExtension,
  type KnowledgeSourceData,
} from "@marshal-desk/contract";
import { ORPCError } from "@orpc/client";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";

import { GENERIC_ERROR, NETWORK_ERROR } from "@/lib/errors";
import { client, orpc } from "@/lib/orpc/client";

/** A file on its way to the bucket (presign → PUT → confirm). */
export type PendingUpload = { id: string; fileName: string; size: number };

const STORAGE_FAILED = "The upload didn't finish. Try again.";

/** The bucket refused the PUT or was unreachable. */
class StorageError extends Error {}

/** What to tell the owner when a knowledge call fails. */
export function knowledgeErrorMessage(error: unknown): string {
  if (error instanceof StorageError) return error.message;
  if (error instanceof ORPCError) {
    switch (error.code) {
      case "INVALID_FILE":
        return "Use a PDF, Markdown or TXT file up to 10 MB.";
      case "STORAGE_UNAVAILABLE":
        return "Uploads aren't available right now. Try again in a moment.";
      case "KNOWLEDGE_SOURCE_NOT_FOUND":
        return "That source no longer exists.";
    }
    return GENERIC_ERROR;
  }
  if (error instanceof TypeError) return NETWORK_ERROR;
  return GENERIC_ERROR;
}

/** Why a picked file can't be uploaded, or null when it can. */
export function fileProblem(file: File): string | null {
  if (!knowledgeFileExtension(file.name))
    return "use a PDF, Markdown or TXT file.";
  if (file.size === 0) return "the file is empty.";
  if (file.size > KNOWLEDGE_LIMITS.fileBytes)
    return "files can be up to 10 MB.";
  return null;
}

/** Newest first, as `knowledge.list` returns them. */
function byNewest(a: KnowledgeSourceData, b: KnowledgeSourceData) {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/**
 * The workspace's knowledge sources (`dashboard.knowledge.list`) and the
 * writes that change them. Each write updates the list cache from its
 * response, so what the page shows is what Postgres holds; deletes are
 * optimistic and come back if the server refuses.
 */
export function useKnowledgeSources() {
  const queryClient = useQueryClient();
  const listKey = orpc.dashboard.knowledge.list.queryKey();
  const { data: sources } = useSuspenseQuery(
    orpc.dashboard.knowledge.list.queryOptions(),
  );
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [deleting, setDeleting] = useState<ReadonlySet<string>>(new Set());

  /** Puts a saved source into the list (replacing it when already there). */
  function upsert(source: KnowledgeSourceData) {
    void queryClient.cancelQueries({ queryKey: listKey });
    queryClient.setQueryData(listKey, (current = []) =>
      [source, ...current.filter((item) => item.id !== source.id)].sort(
        byNewest,
      ),
    );
  }

  /** Uploads one file; resolves with an error message, or null on success. */
  async function upload(file: File): Promise<string | null> {
    const pending: PendingUpload = {
      id: crypto.randomUUID(),
      fileName: file.name,
      size: file.size,
    };
    setUploads((current) => [pending, ...current]);
    try {
      const { key, uploadUrl, headers } =
        await client.dashboard.knowledge.presignFile({
          fileName: file.name,
          size: file.size,
        });
      let response: Response;
      try {
        response = await fetch(uploadUrl, {
          method: "PUT",
          headers,
          body: file,
        });
      } catch {
        throw new StorageError(NETWORK_ERROR);
      }
      if (!response.ok) throw new StorageError(STORAGE_FAILED);
      upsert(
        await client.dashboard.knowledge.confirmFile({
          key,
          fileName: file.name,
        }),
      );
      return null;
    } catch (error) {
      return knowledgeErrorMessage(error);
    } finally {
      setUploads((current) => current.filter((item) => item.id !== pending.id));
    }
  }

  /** Rejects with the message to show when the save fails. */
  async function saveText(
    values: { title: string; text: string },
    editingId?: string,
  ) {
    try {
      upsert(
        editingId
          ? await client.dashboard.knowledge.updateText({
              id: editingId,
              ...values,
            })
          : await client.dashboard.knowledge.createText(values),
      );
    } catch (error) {
      if (
        error instanceof ORPCError &&
        error.code === "KNOWLEDGE_SOURCE_NOT_FOUND"
      ) {
        void queryClient.invalidateQueries({ queryKey: listKey });
      }
      throw new Error(knowledgeErrorMessage(error));
    }
  }

  /** A text source's title and text, for the edit dialog. */
  function loadText(id: string) {
    return queryClient.fetchQuery({
      ...orpc.dashboard.knowledge.getText.queryOptions({ input: { id } }),
      // Always the stored text, never an older copy.
      staleTime: 0,
    });
  }

  /** Removes it from the list at once; it comes back if the delete fails. */
  async function remove(id: string): Promise<string | null> {
    const source = sources.find((item) => item.id === id);
    if (!source || deleting.has(id)) return null;
    setDeleting((current) => new Set(current).add(id));
    void queryClient.cancelQueries({ queryKey: listKey });
    queryClient.setQueryData(listKey, (current = []) =>
      current.filter((item) => item.id !== id),
    );
    try {
      await client.dashboard.knowledge.remove({ id });
      return null;
    } catch (error) {
      queryClient.setQueryData(listKey, (current = []) =>
        current.some((item) => item.id === id)
          ? current
          : [source, ...current].sort(byNewest),
      );
      return knowledgeErrorMessage(error);
    } finally {
      setDeleting((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  return { sources, uploads, upload, saveText, loadText, remove };
}
