import { handleOpenAPI } from "@/server/handlers";

// Headroom for work after the response (after()): realtime publishes and,
// later, the agent pipeline.
export const maxDuration = 60;

export const HEAD = handleOpenAPI;
export const GET = handleOpenAPI;
export const POST = handleOpenAPI;
export const PUT = handleOpenAPI;
export const PATCH = handleOpenAPI;
export const DELETE = handleOpenAPI;
