// Neon Function `ingest`: indexes knowledge sources. Neon's storage trigger
// `knowledge-object-created` (neon.ts) POSTs here for every object created
// under `uploads/knowledge/`. See README.md.
import { createDeps } from "./src/deps";
import { createHandler } from "./src/handler";
import type { IngestDeps } from "./src/ingest";

// Created on the first delivery, then reused: the bundle loads without env.
let deps: IngestDeps | undefined;

const handle = createHandler(() => (deps ??= createDeps()));

export default {
  async fetch(request: Request): Promise<Response> {
    return handle(request);
  },
};
