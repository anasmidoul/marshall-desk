// Widget settings, allowed domains and the agent avatar (dashboard Home).
// Every procedure here runs behind requireWorkspace: the workspace comes only
// from the owner's membership, and all reads and writes go through the
// workspace-scoped client in `context.db`.
import { randomUUID } from "node:crypto";

import {
  AVATAR_CONTENT_TYPES,
  WIDGET_LIMITS,
  type WidgetSettingsData,
} from "@marshal-desk/contract";
import { WidgetPosition, type WorkspaceDb } from "@marshal-desk/db";
import { isAgentOn } from "@marshal-desk/shared";
import { ORPCError } from "@orpc/server";

import { base } from "./base";
import type { AvatarStorage } from "./context";
import { LOCALHOST, normalizeHostname } from "./domains";
import { requireWorkspace } from "./middleware";
import { readySourceExists } from "./widget/conversation";
import { deleteQuietly, withStorage } from "./storage";
import {
  refreshSuggestedQuestions,
  saveOwnQuestions,
} from "./suggested-questions";

type AvatarContentType = (typeof AVATAR_CONTENT_TYPES)[number];

const POSITION_TO_DB = {
  "bottom-left": WidgetPosition.bottom_left,
  "bottom-right": WidgetPosition.bottom_right,
} as const;
const POSITION_FROM_DB = {
  [WidgetPosition.bottom_left]: "bottom-left",
  [WidgetPosition.bottom_right]: "bottom-right",
} as const;

/** The full settings of one workspace, as every settings procedure returns them. */
export async function loadSettings(
  db: WorkspaceDb,
  workspaceId: string,
  storage: AvatarStorage,
): Promise<WidgetSettingsData> {
  const [workspace, domains, readySource] = await Promise.all([
    db.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        agentName: true,
        greeting: true,
        widgetColor: true,
        widgetPosition: true,
        agentEnabled: true,
        agentAvatarKey: true,
        widgetKey: true,
      },
    }),
    db.allowedDomain.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { hostname: true },
    }),
    readySourceExists(db),
  ]);
  // The membership was just read, so this only happens if the workspace was
  // deleted in between.
  if (!workspace) throw new ORPCError("NO_WORKSPACE");
  return {
    agentName: workspace.agentName,
    greeting: workspace.greeting,
    color: workspace.widgetColor,
    position: POSITION_FROM_DB[workspace.widgetPosition],
    agentEnabled: workspace.agentEnabled,
    agentOn: isAgentOn({
      agentEnabled: workspace.agentEnabled,
      hasReadySource: readySource,
    }),
    avatarUrl: workspace.agentAvatarKey
      ? storage.publicUrl(workspace.agentAvatarKey)
      : null,
    widgetKey: workspace.widgetKey,
    allowedDomains: domains.map((domain) => domain.hostname),
  };
}

const workspaceSettings = base.dashboard.settings;

const getSettings = workspaceSettings.get
  .use(requireWorkspace)
  .handler(({ context }) =>
    loadSettings(context.db, context.workspaceId, context.storage),
  );

const updateSettings = workspaceSettings.update
  .use(requireWorkspace)
  .handler(async ({ context, input }) => {
    await context.db.workspace.update({
      where: { id: context.workspaceId },
      data: {
        agentName: input.agentName,
        greeting: input.greeting,
        widgetColor: input.color,
        widgetPosition:
          input.position === undefined
            ? undefined
            : POSITION_TO_DB[input.position],
        agentEnabled: input.agentEnabled,
      },
    });
    return loadSettings(context.db, context.workspaceId, context.storage);
  });

// ---------------------------------------------------------------------------
// Suggested questions (see suggested-questions.ts)

const getSuggestedQuestions = base.dashboard.suggestedQuestions.get
  .use(requireWorkspace)
  .handler(({ context }) =>
    refreshSuggestedQuestions(
      context.db,
      context.workspaceId,
      context.suggestQuestions,
    ),
  );

const updateSuggestedQuestions = base.dashboard.suggestedQuestions.update
  .use(requireWorkspace)
  .handler(({ context, input }) =>
    saveOwnQuestions(context.db, context.workspaceId, input.questions),
  );

const regenerateSuggestedQuestions =
  base.dashboard.suggestedQuestions.regenerate
    .use(requireWorkspace)
    .handler(async ({ context, errors }) => {
      if (!context.suggestQuestions) throw errors.GENERATION_FAILED();
      try {
        return await refreshSuggestedQuestions(
          context.db,
          context.workspaceId,
          context.suggestQuestions,
          { force: true },
        );
      } catch {
        throw errors.GENERATION_FAILED();
      }
    });

// ---------------------------------------------------------------------------
// Allowed domains

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}

function isSerializationFailure(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

const addDomain = base.dashboard.domains.add
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const hostname = normalizeHostname(input.domain);
    if (hostname === null) throw errors.INVALID_DOMAIN();
    // localhost is always allowed, so it is "already on the list".
    if (hostname === LOCALHOST) throw errors.DOMAIN_EXISTS();

    try {
      await context.db.transaction(
        async (tx) => {
          const existing = await tx.allowedDomain.findMany({
            select: { hostname: true },
          });
          if (existing.some((domain) => domain.hostname === hostname)) {
            throw errors.DOMAIN_EXISTS();
          }
          if (existing.length >= WIDGET_LIMITS.allowedDomains) {
            throw errors.DOMAIN_LIMIT();
          }
          await tx.allowedDomain.create({
            data: { workspaceId: context.workspaceId, hostname },
          });
        },
        { isolationLevel: "Serializable" },
      );
    } catch (error) {
      // A concurrent add of the same hostname won the race.
      if (isUniqueViolation(error)) throw errors.DOMAIN_EXISTS();
      if (isSerializationFailure(error)) {
        const current = await context.db.allowedDomain.findMany({
          select: { hostname: true },
        });
        if (current.some((domain) => domain.hostname === hostname)) {
          throw errors.DOMAIN_EXISTS();
        }
        if (current.length >= WIDGET_LIMITS.allowedDomains) {
          throw errors.DOMAIN_LIMIT();
        }
      }
      throw error;
    }
    return loadSettings(context.db, context.workspaceId, context.storage);
  });

const removeDomain = base.dashboard.domains.remove
  .use(requireWorkspace)
  .handler(async ({ context, input }) => {
    const hostname = normalizeHostname(input.domain);
    // Removing something that isn't on the list is a no-op.
    if (hostname !== null && hostname !== LOCALHOST) {
      await context.db.allowedDomain.deleteMany({ where: { hostname } });
    }
    return loadSettings(context.db, context.workspaceId, context.storage);
  });

// ---------------------------------------------------------------------------
// Agent avatar

const EXTENSIONS: Record<AvatarContentType, "png" | "jpg" | "webp"> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const CONTENT_TYPES_BY_EXTENSION: Record<string, AvatarContentType> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY_NAME = new RegExp(`^(${UUID})\\.(png|jpg|webp)$`);

function avatarPrefix(workspaceId: string) {
  return `avatars/${workspaceId}/`;
}

/**
 * The extension of a key this workspace could have been given by presign
 * (`avatars/<workspaceId>/<uuid>.<png|jpg|webp>`), or null for any other key.
 */
function avatarKeyExtension(key: string, workspaceId: string): string | null {
  const prefix = avatarPrefix(workspaceId);
  if (!key.startsWith(prefix)) return null;
  return KEY_NAME.exec(key.slice(prefix.length))?.[2] ?? null;
}

const MAGIC_BYTES_LENGTH = 12;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0) {
  return signature.every((byte, i) => bytes[offset + i] === byte);
}

/** Whether the file's first bytes are those of its declared image type. */
function hasImageSignature(bytes: Uint8Array, type: AvatarContentType) {
  switch (type) {
    case "image/png":
      return startsWith(
        bytes,
        [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      );
    case "image/jpeg":
      return startsWith(bytes, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return (
        startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
      );
  }
}

function mediaType(contentType: string | null): string | null {
  return contentType?.split(";")[0]?.trim().toLowerCase() ?? null;
}

const presignAvatar = base.dashboard.avatar.presign
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const key = `${avatarPrefix(context.workspaceId)}${randomUUID()}.${EXTENSIONS[input.contentType]}`;
    const { url, headers } = await withStorage(
      () =>
        context.storage.presignPut({
          key,
          contentType: input.contentType,
          size: input.size,
        }),
      () => errors.STORAGE_UNAVAILABLE(),
    );
    return { key, uploadUrl: url, headers };
  });

const confirmAvatar = base.dashboard.avatar.confirm
  .use(requireWorkspace)
  .handler(async ({ context, input, errors }) => {
    const { db, storage, workspaceId } = context;
    const { key } = input;

    // A key this workspace wasn't given is refused without touching storage.
    const extension = avatarKeyExtension(key, workspaceId);
    if (extension === null) throw errors.INVALID_AVATAR();
    const expectedType = CONTENT_TYPES_BY_EXTENSION[extension]!;

    const current = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { agentAvatarKey: true },
    });
    if (!current) throw errors.NO_WORKSPACE();
    if (current.agentAvatarKey === key) {
      return loadSettings(db, workspaceId, storage);
    }

    const unavailable = () => errors.STORAGE_UNAVAILABLE();
    const object = await withStorage(() => storage.head(key), unavailable);
    if (!object) throw errors.INVALID_AVATAR();

    const reject = async () => {
      await deleteQuietly(storage, key);
      return errors.INVALID_AVATAR();
    };
    if (
      object.size <= 0 ||
      object.size > WIDGET_LIMITS.avatarBytes ||
      mediaType(object.contentType) !== expectedType
    ) {
      throw await reject();
    }
    const prefix = await withStorage(
      () => storage.readPrefix(key, MAGIC_BYTES_LENGTH),
      unavailable,
    );
    if (!hasImageSignature(prefix, expectedType)) throw await reject();

    await db.workspace.update({
      where: { id: workspaceId },
      data: { agentAvatarKey: key },
    });
    if (current.agentAvatarKey) {
      await deleteQuietly(storage, current.agentAvatarKey);
    }
    return loadSettings(db, workspaceId, storage);
  });

const removeAvatar = base.dashboard.avatar.remove
  .use(requireWorkspace)
  .handler(async ({ context }) => {
    const { db, storage, workspaceId } = context;
    const current = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { agentAvatarKey: true },
    });
    if (current?.agentAvatarKey) {
      await db.workspace.update({
        where: { id: workspaceId },
        data: { agentAvatarKey: null },
      });
      await deleteQuietly(storage, current.agentAvatarKey);
    }
    return loadSettings(db, workspaceId, storage);
  });

export const settingsRouter = {
  settings: { get: getSettings, update: updateSettings },
  suggestedQuestions: {
    get: getSuggestedQuestions,
    update: updateSuggestedQuestions,
    regenerate: regenerateSuggestedQuestions,
  },
  domains: { add: addDomain, remove: removeDomain },
  avatar: {
    presign: presignAvatar,
    confirm: confirmAvatar,
    remove: removeAvatar,
  },
};
