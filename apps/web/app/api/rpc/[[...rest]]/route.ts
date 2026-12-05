import { handleRPC } from "@/server/handlers";

// Headroom for work after the response (after()): realtime publishes and,
// later, the agent pipeline.
export const maxDuration = 60;

export const HEAD = handleRPC;
export const GET = handleRPC;
export const POST = handleRPC;
export const PUT = handleRPC;
export const PATCH = handleRPC;
export const DELETE = handleRPC;
