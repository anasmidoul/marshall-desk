// Bindings and configuration of the realtime Worker (see wrangler.jsonc).
// Hand-written instead of `wrangler types` so typechecking needs no network.
declare namespace Cloudflare {
  interface Env {
    Conversation: DurableObjectNamespace<import("./index").Conversation>;
    Workspace: DurableObjectNamespace<import("./index").Workspace>;
    /**
     * Secret: the `Origin`s accepted on upgrades, one origin or a
     * comma-separated list (the Next.js app, plus a preview domain).
     */
    APP_ORIGIN: string;
    /** Secret: verifies visitor JWTs (shared with Next.js). */
    VISITOR_JWT_SECRET: string;
    /** Secret: verifies owner room tickets (shared with Next.js). */
    REALTIME_TICKET_SECRET: string;
    /** Secret: bearer token Next.js sends when publishing. */
    REALTIME_PUBLISH_SECRET: string;
  }
}

interface Env extends Cloudflare.Env {}
