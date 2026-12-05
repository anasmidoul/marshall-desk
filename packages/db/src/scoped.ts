import type { PrismaClient } from "../generated/prisma/client";

import { getRuntimeClient } from "./client";

/**
 * Workspace isolation (ADR 0005). There is no row-level security, so this
 * extension is the boundary: every query a procedure runs goes through it.
 *
 * Each workspace-owned model registers how its rows are tied to a workspace
 * and which of its fields are relations. A model missing from this registry
 * cannot be queried through the scoped client at all (fail closed), so a new
 * model has to be added here before procedures can use it.
 */
type ScopedModel = {
  /** Filter that limits rows to one workspace. */
  scope: (workspaceId: string) => Record<string, unknown>;
  /** Column that holds the workspace ID on create, or null when rows can't be created through the scoped client. */
  workspaceColumn: string | null;
  /** Columns a scoped update may never change. */
  immutable: readonly string[];
  /** Relation fields. Nested writes through them are refused (they could connect rows of another workspace). */
  relations: readonly string[];
};

const MODELS: Record<string, ScopedModel> = {
  Workspace: {
    scope: (workspaceId) => ({ id: workspaceId }),
    // New workspaces come only from createWorkspaceForOwner (onboarding).
    workspaceColumn: null,
    // The widget key is public but stable: snippets on customers' sites use it.
    immutable: ["id", "widgetKey"],
    relations: [
      "members",
      "allowedDomains",
      "visitors",
      "conversations",
      "messages",
      "knowledgeSources",
    ],
  },
  WorkspaceMember: {
    scope: (workspaceId) => ({ workspaceId }),
    // Membership grants access to a workspace, so it is never created or
    // re-pointed here: the owner's row comes from createWorkspaceForOwner, and
    // further members wait for invites (a later milestone with its own checks).
    // Otherwise any procedure could add an arbitrary user to its workspace.
    workspaceColumn: null,
    immutable: ["id", "workspaceId", "userId"],
    relations: ["workspace"],
  },
  AllowedDomain: {
    scope: (workspaceId) => ({ workspaceId }),
    workspaceColumn: "workspaceId",
    immutable: ["id", "workspaceId"],
    relations: ["workspace"],
  },
  Visitor: {
    scope: (workspaceId) => ({ workspaceId }),
    workspaceColumn: "workspaceId",
    // The key hash is the visitor's identity; it never changes.
    immutable: ["id", "workspaceId", "keyHash"],
    relations: ["workspace", "conversations"],
  },
  Conversation: {
    scope: (workspaceId) => ({ workspaceId }),
    workspaceColumn: "workspaceId",
    // The composite foreign key (workspace_id, visitor_id) also keeps a
    // conversation's visitor inside its workspace at the database level.
    immutable: ["id", "workspaceId", "visitorId"],
    relations: ["workspace", "visitor", "messages"],
  },
  Message: {
    scope: (workspaceId) => ({ workspaceId }),
    workspaceColumn: "workspaceId",
    // Messages are history: nothing about who sent what, where, may change.
    immutable: [
      "id",
      "workspaceId",
      "conversationId",
      "sender",
      "authorUserId",
      "createdAt",
    ],
    relations: ["workspace", "conversation"],
  },
  KnowledgeSource: {
    scope: (workspaceId) => ({ workspaceId }),
    workspaceColumn: "workspaceId",
    // The object key is fixed at creation: it was minted for this workspace.
    immutable: ["id", "workspaceId", "type", "createdAt"],
    relations: ["workspace"],
  },
};

const FILTERED_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "delete",
  "deleteMany",
]);
const UPDATE_OPERATIONS = new Set([
  "update",
  "updateMany",
  "updateManyAndReturn",
]);
const CREATE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
]);

export class WorkspaceScopeError extends Error {
  constructor(message: string) {
    super(`Workspace-scoped client: ${message}`);
    this.name = "WorkspaceScopeError";
  }
}

type Args = Record<string, unknown>;

/**
 * Adds the workspace filter with AND, keeping the caller's own filter intact.
 * Works for unique where inputs too (findUnique, update, delete, upsert),
 * since their unique fields stay at the top level.
 */
function scopeWhere(where: unknown, scope: Args): Args {
  const base = (where ?? {}) as Args;
  const existing =
    base["AND"] === undefined
      ? []
      : Array.isArray(base["AND"])
        ? base["AND"]
        : [base["AND"]];
  return { ...base, AND: [...existing, scope] };
}

function checkNoRelationWrites(
  model: string,
  config: ScopedModel,
  data: Args,
): void {
  for (const relation of config.relations) {
    if (relation in data) {
      throw new WorkspaceScopeError(
        `nested writes through ${model}.${relation} are not allowed; write the related model directly.`,
      );
    }
  }
}

function scopeCreateData(
  model: string,
  config: ScopedModel,
  workspaceId: string,
  data: unknown,
): Args {
  if (config.workspaceColumn === null) {
    throw new WorkspaceScopeError(`${model} rows cannot be created here.`);
  }
  const row = { ...(data as Args) };
  checkNoRelationWrites(model, config, row);
  const supplied = row[config.workspaceColumn];
  if (supplied !== undefined && supplied !== workspaceId) {
    throw new WorkspaceScopeError(
      `cannot create ${model} rows in another workspace.`,
    );
  }
  row[config.workspaceColumn] = workspaceId;
  return row;
}

function checkUpdateData(model: string, config: ScopedModel, data: unknown) {
  const row = (data ?? {}) as Args;
  checkNoRelationWrites(model, config, row);
  for (const column of config.immutable) {
    if (column in row) {
      throw new WorkspaceScopeError(`${model}.${column} cannot be changed.`);
    }
  }
}

function extendForWorkspace(client: PrismaClient, workspaceId: string) {
  return client.$extends({
    name: "workspace-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const config = MODELS[model];
          if (!config) {
            throw new WorkspaceScopeError(
              `${model} is not registered as a workspace-owned model.`,
            );
          }
          const scope = config.scope(workspaceId);
          const next: Args = { ...((args ?? {}) as Args) };

          if (FILTERED_OPERATIONS.has(operation)) {
            if (UPDATE_OPERATIONS.has(operation)) {
              checkUpdateData(model, config, next["data"]);
            }
            next["where"] = scopeWhere(next["where"], scope);
          } else if (CREATE_OPERATIONS.has(operation)) {
            next["data"] = Array.isArray(next["data"])
              ? next["data"].map((row) =>
                  scopeCreateData(model, config, workspaceId, row),
                )
              : scopeCreateData(model, config, workspaceId, next["data"]);
          } else if (operation === "upsert") {
            checkUpdateData(model, config, next["update"]);
            next["create"] = scopeCreateData(
              model,
              config,
              workspaceId,
              next["create"],
            );
            next["where"] = scopeWhere(next["where"], scope);
          } else {
            throw new WorkspaceScopeError(
              `operation ${operation} is not supported.`,
            );
          }
          return query(next as typeof args);
        },
      },
    },
  });
}

type ExtendedClient = ReturnType<typeof extendForWorkspace>;

/**
 * Operations a scoped delegate exposes: exactly those the extension above
 * handles. Prisma delegates carry more (`$parent`, which is the raw
 * PrismaClient, plus `fields` and others), so procedures get plain frozen
 * objects with only these functions instead of the delegates themselves.
 */
const SCOPED_OPERATIONS = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
] as const;

type ScopedOperation = (typeof SCOPED_OPERATIONS)[number];

function exposeOperations<Delegate extends Record<ScopedOperation, unknown>>(
  delegate: Delegate,
): Readonly<Pick<Delegate, ScopedOperation>> {
  const wrapper: Record<string, unknown> = {};
  for (const operation of SCOPED_OPERATIONS) {
    const fn = delegate[operation] as (...args: unknown[]) => unknown;
    wrapper[operation] = fn.bind(delegate);
  }
  return Object.freeze(wrapper) as Pick<Delegate, ScopedOperation>;
}

/**
 * The only database handle procedures receive: per-model objects whose every
 * query is limited to one workspace. Raw SQL (`$queryRaw`, `$executeRaw`),
 * `$transaction`, connection methods and the delegates' internals are
 * deliberately absent; raw SQL goes through TypedSQL functions that take the
 * workspace ID.
 */
export type WorkspaceDb = Readonly<{
  workspace: Readonly<Pick<ExtendedClient["workspace"], ScopedOperation>>;
  workspaceMember: Readonly<
    Pick<ExtendedClient["workspaceMember"], ScopedOperation>
  >;
  allowedDomain: Readonly<
    Pick<ExtendedClient["allowedDomain"], ScopedOperation>
  >;
  visitor: Readonly<Pick<ExtendedClient["visitor"], ScopedOperation>>;
  conversation: Readonly<Pick<ExtendedClient["conversation"], ScopedOperation>>;
  message: Readonly<Pick<ExtendedClient["message"], ScopedOperation>>;
  knowledgeSource: Readonly<
    Pick<ExtendedClient["knowledgeSource"], ScopedOperation>
  >;
  /**
   * Runs `fn` in one interactive transaction. `tx` is scoped exactly like
   * this client (same workspace, same operations); nested transactions are
   * not available inside it.
   */
  transaction: <T>(fn: (tx: WorkspaceTx) => Promise<T>) => Promise<T>;
}>;

/** The scoped client inside a transaction: the same delegates, no `transaction`. */
export type WorkspaceTx = Omit<WorkspaceDb, "transaction">;

/**
 * Returns a client limited to `workspaceId`. Call it only with a workspace ID
 * from a verified source (the owner's membership, the visitor JWT, or a
 * knowledge source row), never with one taken from request input.
 */
export function createWorkspaceDb(workspaceId: string): WorkspaceDb {
  if (!workspaceId) {
    throw new WorkspaceScopeError("a workspace ID is required.");
  }
  const scoped = extendForWorkspace(getRuntimeClient(), workspaceId);
  return Object.freeze({
    ...delegatesOf(scoped),
    transaction: <T>(fn: (tx: WorkspaceTx) => Promise<T>) =>
      // The transaction client of an extended client carries the same query
      // extension, so every query inside is scoped too.
      scoped.$transaction((tx) => fn(Object.freeze(delegatesOf(tx)))),
  });
}

type DelegateSource = Pick<
  ExtendedClient,
  | "workspace"
  | "workspaceMember"
  | "allowedDomain"
  | "visitor"
  | "conversation"
  | "message"
  | "knowledgeSource"
>;

function delegatesOf(source: DelegateSource): WorkspaceTx {
  return {
    workspace: exposeOperations(source.workspace),
    workspaceMember: exposeOperations(source.workspaceMember),
    allowedDomain: exposeOperations(source.allowedDomain),
    visitor: exposeOperations(source.visitor),
    conversation: exposeOperations(source.conversation),
    message: exposeOperations(source.message),
    knowledgeSource: exposeOperations(source.knowledgeSource),
  };
}
