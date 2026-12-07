# MarshallDesk

MarshallDesk lets a business put a chat widget on its website, where an AI agent answers visitors from the business's own knowledge and the business can take over the conversation.

## People and tenancy

**Workspace**:
The space that belongs to one business: its knowledge base, widget, visitors and conversations. An owner has exactly one; nothing is shared between workspaces.
_Avoid_: Organization, tenant, account, company

**Owner**:
The person who signed up and created the workspace. In v1, the only member of their workspace and the only person who uses the dashboard. Appears to visitors by first name and photo.
_Avoid_: Admin, operator, team member, human agent

**Visitor**:
An anonymous person chatting through the widget on the business's website. Never signs up or logs in.
_Avoid_: Customer, user, lead, end user, client

**Visitor key**:
The random secret a visitor's browser keeps so that a returning visitor is recognized and resumes their open conversation.
_Avoid_: Visitor ID, cookie, fingerprint

**Visitor details**:
Anonymous facts captured about a visitor — location, local time, language, device, page and referrer — shown to the owner beside the conversation.
_Avoid_: Visitor metadata, visitor profile, tracking data

## Widget

**Widget**:
The chat window a workspace embeds on its websites. One per workspace.
_Avoid_: Messenger, chatbox, plugin

**Allowed domain**:
A website domain on which the workspace's widget is permitted to run.
_Avoid_: Site, origin, whitelist

**Greeting**:
The owner-written message a visitor sees first when opening the widget. It becomes the first message of the conversation once the visitor writes.
_Avoid_: Welcome message, intro

**Suggested questions**:
Up to four questions offered as a tappable list under the greeting, generated from the Ready knowledge sources and regenerated when they change. The owner can edit them; edited questions stop following the knowledge base until regenerated.
_Avoid_: Quick replies, prompts, chips, badges

**Autosave**:
How widget settings are kept: each change is saved on its own shortly after the owner makes it, with no Save button.
_Avoid_: Draft

## Conversations

**Conversation**:
One thread of messages between a visitor and a workspace. It exists from the visitor's first message; a visitor has at most one open conversation, and writing after it is Closed starts a new one.
_Avoid_: Ticket, chat, session, thread

**Conversation state**:
Who is responsible for replying right now: **Agent** (the agent replies), **Waiting** (handed off, nobody has replied yet), **Human** (the owner replies, the agent is silent), or **Closed**.
_Avoid_: Status, mode, "AI" state

**Handoff**:
The move from Agent to Waiting. Happens automatically when no knowledge matches the question, the agent decides it can't answer from the knowledge it found, the visitor asks for a human (in words or with the button), or the agent fails to reply. The visitor is told a person has been notified.
_Avoid_: Escalation, transfer

**Takeover**:
The owner replying in a conversation, which moves it to Human from any open state.
_Avoid_: Barge-in, claim, assign

**Hand back**:
The owner returning a conversation to the agent, moving it to Agent. The agent waits for the visitor's next message.
_Avoid_: Handoff (that is the other direction), return, release

**Attachment**:
An image sent in a message. Visitors and the owner can send them; the agent cannot. Deferred: not built in v1's current scope (the models are text-only).
_Avoid_: File, upload, media

## Realtime

**Workspace room**:
The live channel for one workspace's inbox: new conversations, activity, typing and owner notifications. Only the owner joins it.
_Avoid_: Channel, inbox socket

**Conversation room**:
The live channel for one conversation, joined by its visitor's widget and by the owner while the conversation is open.
_Avoid_: Thread room, chat room

**Room ticket**:
A short-lived pass that lets the owner join one of their workspace's rooms. Always "room ticket", never "ticket" alone (that word is avoided for conversations).
_Avoid_: Owner token, session token

## AI agent

**Agent**:
The workspace's automated assistant that answers visitors from the knowledge base. Has an owner-set name and avatar and can be switched off.
_Avoid_: Bot, chatbot, AI, assistant

**Message class**:
The category every visitor message gets before the agent does anything else: **On-topic** (a support question about the business), **Small talk** (greetings, thanks, "are you a bot?"), or **Off-topic** (everything else, including attempts to manipulate the agent).
_Avoid_: Intent, category

**Decline**:
The agent's polite refusal of an off-topic message.
_Avoid_: Rejection, block

## Knowledge

**Knowledge base**:
All of a workspace's knowledge sources together; the only thing the agent may answer from.
_Avoid_: Docs, corpus, training data

**Knowledge source**:
One item in the knowledge base: either an uploaded **file** (PDF, Markdown, TXT) or a **text** source the owner writes with a title and can edit.
_Avoid_: Document, upload, article
