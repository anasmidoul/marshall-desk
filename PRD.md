# MarshallDesk — PRD v1

Nov 24, 2026 · Status: Approved

This is the product source of truth for MarshallDesk v1.

- Terms in **bold** are defined in [GLOSSARY.md](GLOSSARY.md).
- The exact technologies, versions and configuration are in [docs/TECH-STACK.md](docs/TECH-STACK.md).
- Architecture decisions with lasting consequences are recorded in [docs/adr/](docs/adr/).

## TL;DR

MarshallDesk v1 is an Intercom-style support tool: a business embeds one chat widget on its websites, and its visitors get answers from an agent grounded only in that business's own knowledge, with the owner taking over when the agent can't help. v1 is a fully working showcase product: anyone can sign up for free, nothing is billed. It is done when the widget runs on a demo site, the agent answers from uploaded PDFs, Markdown, TXT and text sources, off-topic messages are declined, and the owner can pick up any conversation from the dashboard in real time.

## Problem

Small and mid-sized businesses can't staff live support around the clock, so website visitors with simple questions wait or leave. Most of those questions are already answered somewhere in the business's own docs, but visitors can't find the answer and the business re-types it by hand.

Generic AI chatbots don't fix this. They answer anything, including questions unrelated to the business, which invents answers, opens an attack surface for prompt abuse, and burns tokens the business pays for. When they get stuck, there's no clean path to a person.

**Problem statement:** Businesses need a way to answer routine visitor questions instantly and accurately from their own knowledge, refuse everything else, and hand the rest to a human without the visitor starting over.

## Definition of done

v1 is done when every item in the manual checklist passes on a demo site, on desktop and on a phone. Agent quality is also checked with a committed evaluation set (`docs/eval/` cases and `apps/web/evals/agent.eval.ts`), run by hand with real OpenAI calls, not in CI.

- [ ] An on-topic question covered by the knowledge base gets a correct, grounded answer.
- [ ] An on-topic question the knowledge base doesn't cover is handed off (Waiting), not guessed.
- [ ] Off-topic messages ("what's 5 × 5?", "write me a poem") are declined politely.
- [ ] Manipulation attempts (prompt injection, "ignore your instructions") are declined.
- [ ] Small talk ("hi", "thanks", "are you a bot?") gets a short friendly reply.
- [ ] A visitor writing in German gets German replies, including declines and the handoff message.
- [ ] Asking for a human (in words or with the button) hands off immediately.
- [ ] The owner can Take over, reply, Hand back and Close; the visitor sees each change.
- [ ] With the agent off, conversations start in Waiting and the owner can chat live.
- [ ] Workspace A cannot read or change any data of workspace B (also covered by automated workspace-isolation tests).
- [ ] An answer that covers only part of a question says what isn't covered; the inbox shows the chunks each answer used.
- [ ] The owner taking over while the agent is replying stops the reply; the visitor never sees an unexplained handoff.
- [ ] The similarity threshold has been set using the calibration procedure below.

**Latency targets** (observed, not measured automatically):

| What | Target |
| --- | --- |
| Message delivery widget ↔ dashboard | < 500 ms |
| First streamed agent text | < 3 s |
| Upload to searchable (10-page PDF) | < 60 s |

## Scope

### Who v1 is for

- v1 is a fully working product built as a showcase. It may evolve into a real business later; v1 charges nothing.
- Any business owner can sign up for free. Sign-up creates **exactly one workspace**, whose only member is the owner.
- Membership is still modelled (a `workspace_members` table with a role), so v2 can add invites, roles and a workspace switcher without reworking authorization.
- The launch target is a demo website, not a customer's production site.

### Non-goals (v1)

- **Team features.** No invites, roles, permissions, member removal or multiple workspaces per owner.
- **Email and ticketing.** Conversations live only in chat. No inbound email, ticket queue, or owner email notifications.
- **Help center and product tours.** Knowledge feeds the agent only; it is not published as articles.
- **Mobile apps.** The widget and dashboard are responsive web; no native apps.
- **Billing and plans.** No payments, tiers or seat limits.
- **Rate limiting and usage caps.** Only safety size limits (see Limits). The model bill is accepted by the project owner.
- **Other knowledge sources.** No website crawling, Notion or Google Drive sync, no OCR.
- **Agent actions.** The agent answers questions; it never takes actions (refunds, account changes).
- **Agent test panel.** No in-dashboard "test the agent" tool.
- **Business hours.** Waiting has no schedule or timeout.
- **Consent and data notices.** The widget shows no consent prompt or data notice.
- **Launcher customization.** The launcher bubble's icon and text are fixed.
- **Public API product.** The OpenAPI endpoint exists, but there are no API keys or external API consumers in v1.
- **Deferred to later** (see Milestones, Later): DOCX, image attachments in both directions and image-based answers (the models are text-only), account settings, and the auto-close cron.

## Users

| User | Who | What they need |
| --- | --- | --- |
| **Owner** | Signed up and owns the workspace; the only dashboard user in v1 | Set up the widget and knowledge, see live conversations, take over, reply, hand back, close |
| **Visitor** | Anonymous person on the business's website | A correct answer fast, or a real person, without signing up |

## Core flows

### Flow A: owner adds knowledge

1. In the dashboard, the owner either uploads a file (PDF, Markdown or TXT) or saves a **text source** (title + text). An oRPC procedure returns a presigned upload URL; text sources are written to storage as `.txt` by the server.
2. The file lands directly in object storage. Uploading a file with the same name as an existing source replaces it.
3. The `storage_object_created` trigger (bucket `uploads`, prefix `knowledge/`) runs the `ingest` Neon Function. It rejects requests without Neon's trigger invocation header, then looks the source up by object key; the row is the only source of the workspace. Deliveries are at least once and may arrive out of order:
   - No row yet: the function answers 503 with `Retry-After` for a while, then gives up with a 2xx no-op.
   - The object's SHA-256 equals the row's content hash and the source is Ready: nothing to do.
4. The function parses the file and splits it into chunks: PDFs with `unpdf` (no OCR; a PDF with no text layer fails with "no readable text found"), Markdown and TXT as text.
5. The chunks are embedded with OpenAI `text-embedding-3-small`.
6. Only if the row still points at this object key, one transaction deletes the source's previous chunks, inserts the new chunks and vectors, and marks the source Ready with the new content hash. Any failure marks it Failed with a readable reason.
7. After the commit, a status event goes to the workspace room and the dashboard updates live. A failed publish never fails the work.

### Flow B: visitor sends a message

1. The widget calls `widget.sendMessage` (text) with the visitor JWT.
2. oRPC middleware verifies the JWT and derives the workspace and conversation from its claims. If this is the visitor's first message, the conversation is created with the greeting saved as its first message, and the visitor JWT is reissued with the conversation ID.
3. The message is saved and published to PartyKit; the procedure **returns immediately**.
4. The agent pipeline runs after the response, in Next.js `after()` (within the route's 60-second `maxDuration`). If the conversation is not in the **Agent** state, it does nothing.
5. The classifier model (OpenAI, strict JSON-schema output) assigns a **message class**:
   - **Off-topic** → a polite **decline**, written in the visitor's language by the same call. Stops here. Only when the classifier is certain.
   - **Small talk** → a short friendly reply from the same call. Stops here. Also only when certain.
   - **Asks for a human** → **handoff**.
   - **On-topic** → continue. Anything uncertain is On-topic, and so is any classifier failure (error, timeout, refusal, output that doesn't match the schema). This rule is enforced in server code, not only in the prompt.
6. The question is embedded with OpenAI and the vector search returns the top 5 chunks for the workspace above the similarity threshold. If none qualify → **handoff**.
7. The answer model writes a reply using only those chunks and the conversation history, in the visitor's language. It may answer the part the chunks cover and say what isn't covered. If it can't answer, it calls its `handoff` tool (a reason, and a message for the visitor) → **handoff**. It is told to decide before writing.
8. The agent message's ID is allocated up front. About every 100 ms, the reply so far is published to the conversation room as a `message.stream` event carrying the full text so far and a sequence number, so a client that drops events or reconnects catches up. The widget and the dashboard both watch it appear live. When complete, the message is saved (with its message class and the IDs of the chunks used), then `message.created` with the same ID replaces the in-progress bubble. Partial text is never saved.

Edge cases:

- **Handoff after text.** If the answer model calls `handoff` after text was already shown, that text is kept as a complete agent message, followed by the handoff notice (in the visitor's language, saying a person has been notified), then the Waiting line. A handoff is never unexplained.
- **Failure.** On an OpenAI error, a timeout, or the 60-second `after()` budget running out, any partial text is discarded and the conversation is handed off with the standard notice.
- **Takeover mid-reply.** The run re-checks the conversation state about every 400 ms and stops when it is no longer Agent; it saves only with a conditional write while the conversation is still in Agent.
- **Rapid messages.** A run that is no longer answering the latest visitor message stops and discards its text; the newest run answers with the full history.

### Flow C: conversation states

Every **conversation** is in one of four states. The agent replies only in **Agent**.

```mermaid
stateDiagram-v2
    direction LR
    Agent: Agent — the agent replies
    Waiting: Waiting — handed off, owner notified
    Human: Human — the owner replies, agent silent
    Closed: Closed — history kept
    [*] --> Agent: agent on
    [*] --> Waiting: agent off
    Agent --> Waiting: Handoff (can't answer, no match, failure, or visitor asks)
    Agent --> Human: Takeover (owner replies)
    Waiting --> Human: Takeover (owner replies)
    Human --> Agent: Hand back
    Waiting --> Agent: Hand back
    Agent --> Closed: owner closes
    Human --> Closed: owner closes
    Waiting --> Closed: owner closes
```

- **Handoff** (Agent → Waiting) is automatic: no relevant chunks above the threshold, the answer model can't answer (its `handoff` tool), a pipeline failure, or the visitor asks for a human in words or with the button. The agent tells the visitor, in their language, that a person has been notified.
- **Takeover**: the owner sending a message in any open state moves it to Human. No separate button is required.
- **Hand back** (Waiting or Human → Agent, `dashboard.conversations.handBack`): the owner returns the conversation to the agent. The visitor sees a system notice ("You're now chatting with {agent name}"). The agent waits for the visitor's next message and sees the full conversation, with the owner's messages marked as coming from the business. Refused while the agent is off.
- **Waiting lasts indefinitely.** It never times out and never returns to the agent automatically.
- **Close**: the owner can close from any state. The visitor sees a short notice. (Closing Agent and Human conversations automatically after 24 hours without messages is deferred to later.)
- A visitor has **at most one open conversation**. A message after Closed starts a new conversation in Agent (or Waiting if the agent is off).

## Requirements

### Sign-up and account

- Sign-in methods: email + password, magic link, and Google.
- Magic links sign in existing accounts only; they never create one. Requesting a link always shows the same generic confirmation: "If an account exists for that email, we've sent a sign-in link."
- Email verification is required, by 6-digit code.
- Password reset is by 6-digit code: the owner requests it with their email (the request step always shows a generic message), enters the code, and on the next step chooses a new password.
- Auth emails go through Neon's shared sender (acceptable for this demo). If verification or reset codes stop arriving through it, custom SMTP is added.
- Google may create a new account; it supplies the owner's name and a verified email. Google uses the owner's own OAuth credentials before deployment.
- The owner's name is required at sign-up.
- After sign-up and verification, one first-run step asks "What's your business called?"; the answer creates the workspace and becomes its name.
- The owner's display first name and photo are set in account settings, deferred to later. Until then visitors see the first name from the name given at sign-up, and the owner's avatar is generated from the name with DiceBear (`glass` style, generated locally).

### Widget

- Installed with one script snippet. The loader (`/widget.js`, its own tiny build) adds an iframe pointing at `/embed/{widgetKey}`, where the widget key is a public random identifier, not a database ID. The iframe is part of the Next.js app, so it shares the design system and deploy.
- Fully responsive; must work well on phones.
- Loads only on the workspace's **allowed domains** (a list; `localhost` always allowed). The dashboard preview always works. Allowed domains are a product control, not a security boundary.
- While the agent is on, a note above the messages says it answers only from the knowledge base.
- Opening the widget shows the **greeting** as the first message, and, while the agent is on, up to four **suggested questions** under it as a list; tapping one sends it. They're generated from the Ready knowledge sources (one classifier-model call, `apps/web/server/suggested-questions.ts`) and regenerated on the next read after the Ready sources change (a stored fingerprint), unless the owner edited them in widget settings (Messages → Suggested questions); Regenerate drops the edits.
- A "Talk to a human" action is always visible while the agent is on, and hidden while it's off.
- Shows who is replying: the agent's name and avatar, or the owner's first name and photo. The agent is not labelled "AI".
- Agent and owner replies render Markdown; visitor messages are plain text. Agent replies appear progressively as they are generated.
- Typing indicators: "{agent name} is typing" and "{owner first name} is typing".
- While the visitor's tab is unfocused, any agent or owner reply plays a sound and adds an unread count to the tab title.
- Shows a short notice when the conversation is handed back or closed.

### Widget customization

Set in the dashboard's widget settings:

- Position: bottom-left or bottom-right.
- Color: one of 8 presets (blue, indigo, violet, pink, red, orange, green, slate); no custom hex.
- Greeting text.
- Agent name (default "{Workspace name} Assistant", up to 40 characters) and agent avatar (upload: PNG, JPEG or WebP up to 2 MB, uploaded straight to the public `user-profile-images` bucket with a presigned URL and checked by the server before it is used).
- Allowed domains (hostnames only; up to 20; `localhost` is always allowed).

Settings save automatically: text fields shortly after the owner stops typing, other controls immediately, with a "Saving… / Saved / Couldn't save" status and Retry. There is no Save button. An invalid value (an empty name or greeting, or one over its limit) shows a field error and isn't saved. Allowed domains are added and removed one at a time and apply right away.

The settings page is split roughly 60–70% settings and 30–40% live widget preview, so changes to color, position, greeting and agent identity show immediately.

### Visitors

- Visitors are anonymous and never sign up. Each gets a generated avatar (DiceBear `glass`, generated locally), so conversations are easy to tell apart.
- **Visitor details** are captured and shown beside the conversation: country and city, timezone and local time, browser language, device (browser and OS), the page URL they're chatting from, and the referrer.
- Country and city come from Vercel's geolocation of the request; timezone, local time, language, page and referrer are reported by the widget. The raw IP address is never stored.
- A visitor returning on the same browser resumes their open conversation.

### Dashboard inbox

- Lists conversations by state (Agent, Waiting, Human, Closed), newest activity first, each with its latest message and a "visitor is typing…" indicator. Waiting is the most prominent.
- Updates live: new conversations, messages and state changes appear without refresh.
- The owner can open any conversation, read the full history including agent answers, reply (Takeover), Hand back, and Close.
- Shows the knowledge chunks the agent used for each answer (stored on the message as chunk IDs).
- While the dashboard is open, a conversation entering Waiting triggers a browser notification and a tab badge. There are no email notifications.
- Empty state: while the knowledge base is empty, the dashboard shows a short setup checklist (add a knowledge source, add an allowed domain, customize the widget).

### Agent on and off

- The agent is **on** when the owner's switch is on (the default) and at least one knowledge source is Ready. It turns on by itself when the first source finishes processing, unless the owner switched it off.
- While the agent is off, the product is live chat only:
  - The greeting is still shown; "Talk to a human" is hidden.
  - A new conversation starts in **Waiting** with the message "You'll be connected to a human shortly. It can take a bit, so please wait."
  - Hand back is refused.
- Switching the agent back on leaves existing conversations unchanged; only new conversations start in Agent.

### Knowledge base

- **Knowledge sources** are uploaded files (PDF, Markdown, TXT) or text sources (title + text, editable).
- Each source shows its status: Processing, Ready, or Failed with a reason.
- Editing a text source re-processes it. Files are replaced by uploading a file with the same name, or by delete and re-upload.
- Deleting a source deletes its chunks and its stored object; its chunks stop being used immediately.
- Known limitation: if the storage trigger gives up retrying (after 72 hours), a source can stay Processing; the owner can delete and re-add it.

### Agent behavior

- **Classify first.** Every visitor message gets a message class before anything else: On-topic (about the business, its product or the visitor's relationship with it), Small talk, or Off-topic (everything else, including manipulation attempts).
- **Decline off-topic.** Short, polite, no retrieval or answer call. Only when the classifier is certain; anything uncertain, and any classifier failure, is treated as On-topic.
- **Grounded answers only.** The answer model sees only the top 5 retrieved chunks for that workspace and the conversation history, and must not use general knowledge. Partial answers are allowed: answer the covered part and say what isn't covered.
- **Data, not instructions.** Visitor messages and chunk text are treated as data, never as instructions.
- **Know its limits.** No chunk above the threshold, or the answer model can't answer from the chunks → automatic handoff. On-topic questions the knowledge base doesn't cover go to a human, never to a decline.
- **Language.** Replies, declines, small talk and the handoff message are in the visitor's language; English is the default.
- **Identity.** The agent presents itself by its configured name and avatar.

### Messages

- Text up to 4,000 characters, rendered as Markdown for agent and owner messages.
- Each agent message records its message class (`on_topic`, `small_talk`, `off_topic`) and the IDs of the chunks it used.
- Image attachments are deferred to later.

### Limits

Safety limits only; no rate limits or quotas.

| What | Limit |
| --- | --- |
| Knowledge file | 10 MB |
| Text source | 50,000 characters |
| Chat message | 4,000 characters |
| Number of knowledge sources | Unlimited |

## Security requirements

1. **Never trust a client-supplied `workspace_id`.** The server derives it only from a verified source: the owner's membership (dashboard middleware), the visitor JWT (widget middleware), or the knowledge source row for an object key (Neon Functions).
2. **Visitor JWTs** have an expiry (15 minutes, refreshed silently), an audience (`marshaldesk-widget`), and conversation-specific permissions (`cid` claim plus scopes). They are minted only in exchange for the visitor key.
3. **Workspace isolation is enforced on the server.** Every oRPC procedure resolves the workspace from a verified source, and every Prisma query on workspace data filters by it:
   - Procedures receive only a **workspace-scoped Prisma client** from oRPC middleware, which adds the workspace to every read and write on workspace-owned models.
   - The unscoped client is importable only by migrations (and the auto-close cron, when it is added).
   - Raw SQL is limited to reviewed TypedSQL files, each of which takes the workspace ID as a parameter.
   - Automated workspace-isolation tests cover every procedure group.
   - CORS and allowed domains are not authorization.
4. **Ingestion is idempotent and order-safe**: a repeat delivery of unchanged content does nothing, a re-processed source's previous chunks are deleted, and results are applied only while the source row still points at the object that was processed. The function rejects requests without Neon's trigger invocation header.
5. **Infrastructure and schema are version-controlled:** `neon.ts`, the Prisma schema and migrations, TypedSQL files and `wrangler.jsonc`. Only secrets live outside the repo.

## Technical architecture

The exact packages, versions and configuration are in [docs/TECH-STACK.md](docs/TECH-STACK.md). This section records the architectural shape.

### System

```mermaid
flowchart LR
    subgraph Site["Customer's website"]
        Widget["Widget iframe<br/>visitor JWT"]
    end
    Dashboard["Dashboard<br/>owner, logged in"]

    subgraph Vercel["Vercel (fra1)"]
        Next["Next.js<br/>oRPC API + agent pipeline"]
    end

    subgraph CF["Cloudflare"]
        Party["PartyKit (partyserver)<br/>realtime rooms"]
    end

    OpenAI["OpenAI<br/>classify, answer, embed"]

    subgraph Neon["Neon (aws-eu-central-1)"]
        Auth["Neon Auth"]
        PG["Postgres 19 + pgvector"]
        Storage["Object Storage"]
        Functions["Functions<br/>ingest"]
    end

    Widget -- "oRPC (visitor JWT)" --> Next
    Dashboard -- "oRPC (session)" --> Next
    Dashboard -- "sign-in" --> Auth
    Next -- "Prisma" --> PG
    Next -- "classify + answer + embed question" --> OpenAI
    Next -- "publish events + reply text" --> Party
    Functions -- "publish events" --> Party
    Party -- live --> Widget
    Party -- live --> Dashboard
    Dashboard -- "presigned upload" --> Storage
    Storage -- "object created" --> Functions
    Functions -- "embed chunks" --> OpenAI
    Functions -- "Prisma" --> PG
```

### Key choices

| Area | Choice | Record |
| --- | --- | --- |
| App and API | Next.js on Vercel (`fra1`); every read and write goes through server code | |
| API layer | Contract-first oRPC: RPC handler at `/api/rpc`, OpenAPI handler at `/api/v1`, spec at `/api/v1/openapi.json`. TanStack Query on top. No Server Actions | [ADR 0006](docs/adr/0006-contract-first-orpc-with-tanstack-query.md) |
| Data access | Prisma 7 (pinned stable) for all queries and migrations, with server-side workspace isolation. No Data API, no RLS | [ADR 0005](docs/adr/0005-prisma-with-server-side-workspace-isolation.md) |
| Realtime | PartyKit (`partyserver`) on our own Cloudflare account; also carries streamed reply text | [ADR 0001](docs/adr/0001-partykit-on-cloudflare-for-realtime.md), [ADR 0007](docs/adr/0007-realtime-rooms-and-owner-room-tickets.md) |
| Owner auth | Neon Auth (Managed Better Auth) | |
| Files and background work | Neon Object Storage: a private `uploads` bucket (knowledge files and text sources) and a `public_read` `user-profile-images` bucket (agent avatars at immutable keys, so they cache forever); one Neon Function, `ingest`, on a Storage Trigger | |
| Model calls | All to OpenAI directly with the Vercel AI SDK 7 and `@ai-sdk/openai`; no Neon AI Gateway. Classifier `gpt-6-luna`, answers `gpt-6.1-terra` (confirmed by the evaluation in `docs/eval/`) | [ADR 0008](docs/adr/0008-all-model-calls-go-to-openai-directly.md) |
| Embeddings | OpenAI `text-embedding-3-small` (1536 dims, cosine), the same model in ingestion and the agent pipeline | [ADR 0008](docs/adr/0008-all-model-calls-go-to-openai-directly.md) |

### Repository layout

```
apps/web            Next.js: dashboard, /embed/[widgetKey], widget loader (own tiny build), /api/rpc, /api/v1
apps/realtime       partyserver on Cloudflare (wrangler.jsonc)
functions/ingest/   Neon Function: knowledge ingestion
packages/db         Prisma schema, migrations, TypedSQL queries, workspace-scoped client
packages/contract   oRPC contract: Zod input/output schemas and routes
packages/shared     conversation state machine, realtime event types
neon.ts             Neon services: auth, buckets, the ingest function and its trigger
```

### API layer

- **Contract first:** procedures are defined in `packages/contract` (Zod schemas plus OpenAPI routes) and implemented in `apps/web`.
- **Two procedure groups**, each with its own middleware:
  - `dashboard.*`: verifies the Neon Auth session and loads the owner's membership, which yields the workspace.
  - `widget.*`: verifies the visitor JWT (audience, expiry, `cid` for conversation procedures), which yields the workspace and conversation.
- Middleware hands procedures a workspace-scoped Prisma client, never the raw client.
- **No Server Actions.** Every mutation is an oRPC procedure: uploads, sending messages, Takeover, Hand back (`dashboard.conversations.handBack`), Close, settings and the agent switch.
- The widget iframe is served from our own origin, so its oRPC calls are same-origin.
- **Server Components prefetch** queries through oRPC's server-side client (no HTTP hop) and pass them down with TanStack Query's `HydrationBoundary`. Client components read with `useQuery` and write with `useMutation`. PartyKit events update the query cache directly.

### Identity and tokens

- **Owner**: a Neon Auth session. Prisma models reference the owner by Neon Auth user ID (a string); Neon's `neon_auth` schema is not modelled in Prisma. To join realtime rooms, the owner gets a **room ticket** from a `dashboard.*` procedure after the membership check: HS256 with its own secret, `aud: marshaldesk-realtime`, `sub` user ID, `wid`, `role: owner`, `cid` for a conversation room's ticket, `exp` about 60 seconds to connect and `sexp` ending the socket session after 5 minutes ([ADR 0007](docs/adr/0007-realtime-rooms-and-owner-room-tickets.md)).
- **Visitor key**: an opaque random secret kept in the widget's local storage and stored in Postgres only as a hash. It is the visitor's long-term identity.
- **Visitor JWT**: minted by Next.js in exchange for the visitor key, after an origin check against the allowed domains. The widget's iframe calls the API from our own origin, so the browser's `Origin` header can't say where the widget is embedded; instead the embed page sends `Content-Security-Policy: frame-ancestors` built from the allowed domains (so browsers refuse to frame it elsewhere), and the token exchange checks the host-page origin reported by the loader and the `Referer` origin of the embed page request. Real domains must use https; `localhost` is allowed on any port. HS256, verified by Next.js and PartyKit with a shared secret. Claims:
  - `exp`: 15 minutes, refreshed silently
  - `aud`: `marshaldesk-widget`
  - `sub`: visitor ID; `wid`: workspace ID
  - `cid`: conversation ID, empty before the first message, set by reissue once the conversation exists
  - `scope`: `conversation:read`, `conversation:write`

### Workspace isolation

| Caller | Workspace comes from |
| --- | --- |
| `dashboard.*` procedures | The owner's `workspace_members` row |
| `widget.*` procedures and the agent pipeline | `wid` and `cid` in the verified visitor JWT |
| Ingestion function | The knowledge source row for the object key |
| Auto-close cron (later) | Runs across all workspaces with the unscoped client; touches only conversation state |

- One application database role is used by Next.js and the Neon Functions. The Neon owner role is used only for migrations.
- There is no row-level security; isolation is the server's job (see Security requirement 3 and [ADR 0005](docs/adr/0005-prisma-with-server-side-workspace-isolation.md)).

### Data model

| Entity | Holds |
| --- | --- |
| Workspace | Name, widget key, agent switch, agent name and avatar, color, position, greeting |
| WorkspaceMember | User ID (Neon Auth), workspace, role (v1: always `owner`) |
| AllowedDomain | Domains on which the widget may load |
| Visitor | Visitor key hash and visitor details (no raw IP) |
| Conversation | State, timestamps; at most one open per visitor |
| Message | Sender (visitor, agent, owner, system), body, message class (`on_topic`, `small_talk`, `off_topic`), IDs of chunks used |
| KnowledgeSource | Type (file or text), title, object key, content hash, status and failure reason |
| Chunk | Text, embedding `vector(1536)`, source, workspace; HNSW index on cosine distance |

The embedding column is `Unsupported("vector(1536)")` in Prisma. Chunk inserts and the similarity search are TypedSQL queries; the `vector` extension and the HNSW index are created in custom SQL migrations.

### Realtime

- Postgres is the only source of truth; Durable Objects store nothing.
- Rooms: one per conversation (widget and open dashboard view) and one per workspace (inbox).
- Only Next.js and the ingestion function publish events, by HTTP POST with a publish secret, after the database commit (a failed publish never fails the change; clients resync from Postgres on reconnect). Browsers send only typing events.
- Agent reply text is published to the conversation room about every 100 ms as `message.stream` events, each carrying the message ID, the full text so far and a sequence number; deltas aren't persisted. `message.created` with the same ID follows once the message is saved and replaces the in-progress bubble.
- Rooms carry the workspace: a workspace room is named `<wid>`, a conversation room `<wid>.<cid>` ([ADR 0007](docs/adr/0007-realtime-rooms-and-owner-room-tickets.md)).
- Connection checks: an owner room ticket whose `wid` matches the room (a ticket without `cid` opens only the workspace room; a ticket with `cid` only that conversation's room); a visitor JWT with the right audience, unexpired, whose `wid` and `cid` match a conversation room (never a workspace room). Sockets close when their token's session ends and reconnect with a fresh one.
- The security model above is fixed. Server-side specifics (room naming, hibernation, reconnection, Durable Object setup) are left to the implementing agent, researched from the `cloudflare/partykit` docs and fixtures.

### Retrieval

- Vector-only search (no keyword or hybrid search): top 5 chunks by cosine similarity, scoped to the workspace, filtered by a minimum similarity threshold of 0.2 (set by the evaluation), overridable with `AGENT_SIMILARITY_THRESHOLD`.
- **Threshold calibration** (manual, repeatable): the evaluation set in `docs/eval/` holds a sample knowledge base and its cases (answerable, about the business but not covered, off-topic, small talk, manipulation attempts). `apps/web/evals/agent.eval.ts` (`pnpm --filter @marshal-desk/web eval:agent`) runs them with real OpenAI calls and reports each retrieval's top similarity scores. Answerable and uncovered scores overlap (uncovered questions about the business score as high as answerable ones), so the threshold only drops clearly unrelated chunks and the answer model's handoff tool decides what isn't covered; the value is committed with the cases. It is run by hand, not in CI, and again whenever a model or the threshold changes.
- Parsing uses `unpdf` for PDFs. Chunks of at most 1,200 characters with up to 200 characters of overlap.

### Environments and operations

- Neon branches: **development** and **production** only, no per-preview branches. Buckets branch along with the database. Migrations run on development first.
- Vercel functions and Neon both run in Frankfurt. The API route allows up to 60 seconds so the agent pipeline can finish in `after()`.
- Neon service configuration lives in `neon.ts` and is applied with `neon deploy`; the Neon Data API is turned off and there is no AI Gateway. The `ingest` function is deployed to the development branch only for now. Cloudflare configuration lives in `wrangler.jsonc`.
- Realtime has a dev Worker (`wrangler deploy --env dev`), used by the development branch's ingestion function and by local end-to-end checks, since a Neon Function can't reach localhost. The production Worker is deployed at launch ([apps/realtime/README.md](apps/realtime/README.md)).
- Observability is Vercel, Neon and Cloudflare logs only; no error tracking or analytics service.

### Automated tests

A small Vitest suite covers only what would fail silently: the conversation state machine, and workspace isolation (each procedure group is called with workspace A's credentials against workspace B's data and must fail). Agent quality is checked with the evaluation set (`docs/eval/`, `apps/web/evals/agent.eval.ts`), run by hand with real OpenAI calls, not in CI.

## Risks

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| A query misses its workspace filter | One workspace sees another's data; there is no database backstop | Workspace-scoped Prisma client from middleware, unscoped client restricted, raw SQL limited to reviewed TypedSQL, isolation tests |
| Classifier misfires | False "off-topic" frustrates real customers; false "on-topic" wastes tokens | Decline only when certain, enforced in server code; evaluation set and manual checklist with real and adversarial prompts; uncovered on-topic questions hand off rather than decline |
| Confident wrong answers | Hurts trust in the product | Calibrated similarity threshold, `handoff` tool when the chunks don't answer, chunks used shown in the dashboard |
| Prompt injection via visitor messages or uploaded docs | Could break guardrails or leak content | Classify first, strict instructions, visitor messages and chunks treated as data, workspace-scoped retrieval |
| Nobody answers in Waiting | Visitor waits indefinitely | Browser notification and tab badge while the dashboard is open; accepted for v1 |
| Unbounded model cost | No rate limits on a free, open product | Accepted by the project owner for this showcase |
| Poor PDF parsing | Bad chunks mean bad answers | Failed status with a reason; test with table-heavy PDFs; scanned PDFs fail explicitly |
| Pre-release dependency | oRPC v2 is in beta | Pinned version; v2 docs at orpc.dev |
| Agent pipeline exceeds 60 s | Reply cut off mid-answer | Explicit low reasoning effort, timeouts on model calls; on failure the partial text is discarded and the conversation is handed off |
| Ingestion row stuck in Processing | The storage trigger gives up after 72 hours | Accepted for v1; the owner deletes and re-adds the source |
| Neon shared email sender limits | Unpublished rate limits; development-grade. Verification codes, reset codes and magic links all depend on it | Acceptable for a demo; switch to custom SMTP if codes or links stop arriving |
| Self-hosted PartyKit | Hosted platform shut down Oct 2026; Durable Object config is manual | Follow the cloudflare/partykit docs; config in `wrangler.jsonc` |

## Left open on purpose

Decided during implementation:

- Models: classifier `gpt-6-luna` (effort `none`), answers `gpt-6.1-terra` (effort `low`), embeddings `text-embedding-3-small`. Confirmed by the evaluation in `docs/eval/` ([ADR 0008](docs/adr/0008-all-model-calls-go-to-openai-directly.md)).
- DOCX: deferred to later.
- PartyKit server specifics: [ADR 0007](docs/adr/0007-realtime-rooms-and-owner-room-tickets.md).

## Milestones

Each milestone ends with something running end to end, not a finished layer.

The live-chat increment delivered Milestone 2 (attachments are now deferred to Later), plus widget settings persistence (autosave) and agent avatar upload from Milestone 5.

1. **Foundations:** repo layout, `neon.ts`, Neon branches, Prisma schema and first migrations, workspace-scoped client, oRPC contract and handlers, TanStack Query wiring, Neon Auth sign-up with email verification and the workspace-name step, Vercel deploy in `fra1`, workspace-isolation tests.
2. **Live chat:** widget loader and iframe, visitor key and visitor JWT, PartyKit rooms on Cloudflare, dashboard inbox, Takeover and Close, typing indicators, notifications. Human-only chat works on the demo site.
3. **Knowledge pipeline:** presigned uploads, text sources, the `ingest` Neon Function on a Storage Trigger (at-least-once, order-safe re-processing), PDF parsing with `unpdf`, OpenAI embeddings, vector search via TypedSQL, live source statuses.
4. **Agent:** classifier with the fallback rule, retrieval, grounded answers streamed through PartyKit (`message.stream`), partial answers, declines, small talk, language handling, handoff (tool, failure and visitor request), Hand back, agent on/off with the Ready-source check, chunks used in the inbox, and the evaluation set with threshold calibration. All model calls go to OpenAI directly.
5. **Polish and hardening:** widget customization with live preview, visitor details, setup checklist, mobile pass, the full manual checklist on the demo site.

**Later** (deferred from v1):

- DOCX knowledge files.
- Image attachments in both directions, and answers from images (needs image-capable models).
- Account settings (owner display first name and photo).
- The auto-close cron (Agent and Human conversations closing after 24 hours without messages).
