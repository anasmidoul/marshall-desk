import { errorStatusMap } from "@marshal-desk/contract";
import { OpenAPIGenerator } from "@orpc/openapi";
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { COMMON_ERROR_STATUS_MAP, onError } from "@orpc/server";
import { RPCHandler } from "@orpc/server/fetch";
import { ZodToJsonSchemaConverter } from "@orpc/zod";
import { after } from "next/server";

import { getServerSession } from "@/lib/auth/session";

import { openAIModels } from "./agent/openai";
import { createAgentRunner } from "./agent/pipeline";
import type { InitialContext } from "./context";
import { rejectUnsafeRequest } from "./request-guard";
import { envPublisher } from "./realtime/publish";
import { router } from "./router";
import { openAIQuestionGenerator } from "./suggested-questions";
import { avatarStorage, knowledgeStorage } from "./storage";

/** The agent with OpenAI models; config and the API key are read per run. */
const agent = createAgentRunner({ models: openAIModels });

const statuses = { ...COMMON_ERROR_STATUS_MAP, ...errorStatusMap };

const logErrors = onError((error: unknown) => {
  // Expected errors (UNAUTHORIZED, NO_WORKSPACE, validation) are not logged.
  if (
    error instanceof Error &&
    "status" in error &&
    typeof error.status === "number" &&
    error.status < 500
  ) {
    return;
  }
  console.error(error);
});

/** Built per request, so procedures can read the request (headers, geolocation). */
function contextFor(request: Request): InitialContext {
  return {
    getSession: getServerSession,
    storage: avatarStorage,
    knowledgeStorage,
    publisher: envPublisher,
    // Realtime publishes and the agent pipeline run after the response,
    // within the route's maxDuration.
    defer: (task) => after(task),
    agent,
    suggestQuestions: openAIQuestionGenerator,
    request,
  };
}

const rpcHandler = new RPCHandler(router, {
  errorStatusMap: statuses,
  interceptors: [logErrors],
});

const openAPIHandler = new OpenAPIHandler(router, {
  errorStatusMap: statuses,
  interceptors: [logErrors],
});

export async function handleRPC(request: Request): Promise<Response> {
  const refused = rejectUnsafeRequest(request, { requireJson: false });
  if (refused) return refused;
  const { response } = await rpcHandler.handle(request, {
    prefix: "/api/rpc",
    context: contextFor(request),
  });
  return response ?? new Response("Not found", { status: 404 });
}

const OPENAPI_PREFIX = "/api/v1";
let spec: Promise<unknown> | undefined;

function getSpec() {
  spec ??= new OpenAPIGenerator({
    converters: [new ZodToJsonSchemaConverter()],
  }).generate(router, {
    base: {
      info: { title: "MarshallDesk", version: "1.0.0" },
      servers: [{ url: OPENAPI_PREFIX }],
    },
  });
  return spec;
}

export async function handleOpenAPI(request: Request): Promise<Response> {
  const refused = rejectUnsafeRequest(request, { requireJson: true });
  if (refused) return refused;
  const url = new URL(request.url);
  if (
    request.method === "GET" &&
    url.pathname === `${OPENAPI_PREFIX}/openapi.json`
  ) {
    return Response.json(await getSpec());
  }
  const { response } = await openAPIHandler.handle(request, {
    prefix: OPENAPI_PREFIX,
    context: contextFor(request),
  });
  return response ?? new Response("Not found", { status: 404 });
}
