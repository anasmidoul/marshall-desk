import { handleOpenAPI } from "@/server/handlers";

// The agent pipeline runs in after() within this budget.
export const maxDuration = 60;

export const HEAD = handleOpenAPI;
export const GET = handleOpenAPI;
export const POST = handleOpenAPI;
export const PUT = handleOpenAPI;
export const PATCH = handleOpenAPI;
export const DELETE = handleOpenAPI;
