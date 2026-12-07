// Knowledge base procedures (dashboard Home). Every procedure runs behind
// requireWorkspace: the workspace comes only from the owner's membership, and
// all reads and writes go through the workspace-scoped client in `context.db`.
//
// Content lives in the private `uploads` bucket under
// `knowledge/<workspaceId>/<uuid>.<ext>`: files are uploaded by the browser
// (presign → PUT → confirm), text sources are written here as `.txt`. Every
// new content gets a new key; the old object is deleted once the row points
// at the new one. Sources stay Processing until the ingestion pipeline
// (milestone 3) indexes them.
import { createHash, randomUUID } from "node:crypto";

import {
  KNOWLEDGE_FILE_TYPES,
  KNOWLEDGE_LIMITS,
  knowledgeFileExtension,
  type KnowledgeFileExtension,
  type KnowledgeSourceData,
} from "@marshal-desk/contract";
import type { KnowledgeSource } from "@marshal-desk/db";

import { base } from "./base";
import { requireWorkspace } from "./middleware";
import { deleteQuietly, withStorage } from "./storage";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY_NAME = new RegExp(`^${UUID}\\.(pdf|md|markdown|txt)$`);

function knowledgePrefix(workspaceId: string) {
  return `knowledge/${workspaceId}/`;
}

function newKey(workspaceId: string, extension: KnowledgeFileExtension) {
  return `${knowledgePrefix(workspaceId)}${randomUUID()}.${extension}`;
}

/**
 * The extension of a key this workspace could have been given by presign, or
 * null for any other key (another workspace's, or not one of ours at all).
 */
function keyExtension(
  key: string,
  workspaceId: string,
): KnowledgeFileExtension | null {
  const prefix = knowledgePrefix(workspaceId);
  if (!key.startsWith(prefix)) return null;
  const match = KEY_NAME.exec(key.slice(prefix.length));
  return (match?.[1] as KnowledgeFileExtension | undefined) ?? null;
}

function mediaType(contentType: string | null): string | null {
  return contentType?.split(";")[0]?.trim().toLowerCase() ?? null;
}

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

function toData(source: KnowledgeSource): KnowledgeSourceData {
  return {
    id: source.id,
    type: source.type,
    title: source.title,
    size: source.size,
    status: source.status,
    failureReason: source.failureReason,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

const knowledge = base.dashboard.knowledge;

const listSources = knowledge.list
  .use(requireWorkspace)
  .handler(async ({ context }) => {
    const sources = await context.db.knowledgeSource.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return sources.map(toData);
  });

const presignFile = knowledge.presignFile
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    // The schema accepted the name, so it has an accepted extension.
    const extension = knowledgeFileExtension(input.fileName)!;
    const key = newKey(context.workspaceId, extension);
    const { url, headers } = await withStorage(
      () =>
        context.knowledgeStorage.presignPut({
          key,
          contentType: KNOWLEDGE_FILE_TYPES[extension],
          size: input.size,
        }),
      () => errors.STORAGE_UNAVAILABLE(),
    );
    return { key, uploadUrl: url, headers };
  });

const confirmFile = knowledge.confirmFile
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { db, knowledgeStorage: storage, workspaceId } = context;
    const { key, fileName } = input;

    // A key this workspace wasn't given, or one for another kind of file, is
    // refused without touching storage.
    const extension = keyExtension(key, workspaceId);
    if (
      extension === null ||
      KNOWLEDGE_FILE_TYPES[extension] !==
        KNOWLEDGE_FILE_TYPES[knowledgeFileExtension(fileName)!]
    ) {
      throw errors.INVALID_FILE();
    }

    // Confirming the same upload twice returns the source it created.
    const already = await db.knowledgeSource.findFirst({
      where: { objectKey: key },
    });
    if (already) return toData(already);

    const unavailable = () => errors.STORAGE_UNAVAILABLE();
    const object = await withStorage(() => storage.head(key), unavailable);
    if (!object) throw errors.INVALID_FILE();
    const reject = async () => {
      await deleteQuietly(storage, key);
      return errors.INVALID_FILE();
    };
    if (
      object.size <= 0 ||
      object.size > KNOWLEDGE_LIMITS.fileBytes ||
      mediaType(object.contentType) !== KNOWLEDGE_FILE_TYPES[extension]
    ) {
      throw await reject();
    }
    if (extension === "pdf") {
      const prefix = await withStorage(
        () => storage.readPrefix(key, PDF_SIGNATURE.length),
        unavailable,
      );
      if (!PDF_SIGNATURE.every((byte, i) => prefix[i] === byte)) {
        throw await reject();
      }
    }

    // A file with the same name replaces the earlier one (PRD): same row,
    // new content, processed again.
    const fields = {
      objectKey: key,
      size: object.size,
      contentHash: null,
      status: "processing" as const,
      failureReason: null,
    };
    const save = () =>
      db.transaction(async (tx) => {
        const existing = await tx.knowledgeSource.findFirst({
          where: { type: "file", title: fileName },
        });
        if (existing) {
          const source = await tx.knowledgeSource.update({
            where: { id: existing.id },
            data: fields,
          });
          return { source, replacedKey: existing.objectKey };
        }
        const source = await tx.knowledgeSource.create({
          data: { workspaceId, type: "file", title: fileName, ...fields },
        });
        return { source, replacedKey: null };
      });

    let result: Awaited<ReturnType<typeof save>>;
    try {
      result = await save();
    } catch (error) {
      // A concurrent upload of the same name created the row first
      // (knowledge_sources_one_file_per_title): replace that one instead.
      if (!isUniqueViolation(error)) throw error;
      result = await save();
    }
    if (result.replacedKey) await deleteQuietly(storage, result.replacedKey);
    return toData(result.source);
  });

const createText = knowledge.createText
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { db, knowledgeStorage: storage, workspaceId } = context;
    const key = newKey(workspaceId, "txt");
    await withStorage(
      () => storage.putText(key, input.text),
      () => errors.STORAGE_UNAVAILABLE(),
    );
    try {
      const source = await db.knowledgeSource.create({
        data: {
          workspaceId,
          type: "text",
          title: input.title,
          objectKey: key,
          size: input.text.length,
          contentHash: sha256(input.text),
        },
      });
      return toData(source);
    } catch (error) {
      await deleteQuietly(storage, key);
      throw error;
    }
  });

const chunks = knowledge.chunks
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const source = await context.db.knowledgeSource.findFirst({
      where: { id: input.id },
      select: { id: true, title: true, type: true, status: true },
    });
    if (!source) throw errors.KNOWLEDGE_SOURCE_NOT_FOUND();
    const rows = await context.db.chunk.findMany({
      where: { sourceId: source.id },
      orderBy: { ordinal: "asc" },
      select: { id: true, ordinal: true, text: true },
    });
    return { ...source, chunks: rows };
  });

const getText = knowledge.getText
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const source = await context.db.knowledgeSource.findFirst({
      where: { id: input.id, type: "text" },
      select: { title: true, objectKey: true },
    });
    if (!source) throw errors.KNOWLEDGE_SOURCE_NOT_FOUND();
    const text = await withStorage(
      () => context.knowledgeStorage.getText(source.objectKey),
      () => errors.STORAGE_UNAVAILABLE(),
    );
    if (text === null) throw errors.KNOWLEDGE_SOURCE_NOT_FOUND();
    return { title: source.title, text };
  });

const updateText = knowledge.updateText
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { db, knowledgeStorage: storage, workspaceId } = context;
    const current = await db.knowledgeSource.findFirst({
      where: { id: input.id, type: "text" },
    });
    if (!current) throw errors.KNOWLEDGE_SOURCE_NOT_FOUND();

    const contentHash = sha256(input.text);
    // Only the title changed on an indexed source: no new content to store or
    // process. A Failed (or still Processing) source with the same text goes
    // through as a real update, so saving it again retries the indexing.
    if (contentHash === current.contentHash && current.status === "ready") {
      if (input.title === current.title) return toData(current);
      const source = await db.knowledgeSource.update({
        where: { id: current.id },
        data: { title: input.title },
      });
      return toData(source);
    }

    const key = newKey(workspaceId, "txt");
    await withStorage(
      () => storage.putText(key, input.text),
      () => errors.STORAGE_UNAVAILABLE(),
    );
    let source: KnowledgeSource;
    try {
      source = await db.knowledgeSource.update({
        where: { id: current.id },
        data: {
          title: input.title,
          objectKey: key,
          size: input.text.length,
          contentHash,
          status: "processing",
          failureReason: null,
        },
      });
    } catch (error) {
      await deleteQuietly(storage, key);
      // Deleted while it was being edited.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2025"
      ) {
        throw errors.KNOWLEDGE_SOURCE_NOT_FOUND();
      }
      throw error;
    }
    await deleteQuietly(storage, current.objectKey);
    return toData(source);
  });

const removeSource = knowledge.remove
  .use(requireWorkspace)
  .handler(async ({ context, input }) => {
    const { db, knowledgeStorage: storage } = context;
    const source = await db.knowledgeSource.findFirst({
      where: { id: input.id },
      select: { id: true, objectKey: true },
    });
    if (source) {
      // deleteMany: a concurrent delete of the same row is not an error.
      await db.knowledgeSource.deleteMany({ where: { id: source.id } });
      await deleteQuietly(storage, source.objectKey);
    }
    return { ok: true as const };
  });

export const knowledgeRouter = {
  knowledge: {
    list: listSources,
    presignFile,
    confirmFile,
    createText,
    chunks,
    getText,
    updateText,
    remove: removeSource,
  },
};
