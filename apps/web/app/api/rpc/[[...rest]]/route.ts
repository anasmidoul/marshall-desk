import { handleRPC } from "@/server/handlers";

// The agent pipeline runs in after() within this budget.
export const maxDuration = 60;

export const HEAD = handleRPC;
export const GET = handleRPC;
export const POST = handleRPC;
export const PUT = handleRPC;
export const PATCH = handleRPC;
export const DELETE = handleRPC;
