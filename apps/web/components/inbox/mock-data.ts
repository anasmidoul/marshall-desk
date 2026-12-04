/**
 * Mock inbox data. Frontend only: nothing here comes from the database.
 *
 * The types mirror what the inbox will later read through oRPC, so swapping
 * `createMockConversations` for a query should not change the components.
 * Timestamps are built from a `now` passed in by the client, which keeps them
 * out of server rendering (no hydration mismatch) and makes relative times
 * read naturally ("3m ago").
 */
import type { ConversationState } from "@marshal-desk/shared";

export type { ConversationState };

/** Anonymous facts about a visitor (GLOSSARY: visitor details). */
export type Visitor = {
  id: string;
  /** Visitors are anonymous: the label is derived from their city. */
  label: string;
  city: string;
  country: string;
  /** IANA timezone reported by the widget. */
  timezone: string;
  /** BCP 47 browser language reported by the widget. */
  language: string;
  browser: string;
  os: string;
  /** The page the visitor is chatting from. */
  pageUrl: string;
  /** Referrer reported by the widget; null for direct visits. */
  referrer: string | null;
};

/** One knowledge chunk the agent used for an answer (PRD: dashboard inbox). */
export type KnowledgeChunkRef = {
  id: string;
  /** Title of the knowledge source the chunk belongs to. */
  sourceTitle: string;
  excerpt: string;
};

/** An image sent in a message. Visitors and the owner can send them; the agent cannot. */
export type Attachment = {
  id: string;
  name: string;
  /** Object URL or data URI. */
  url: string;
  width: number;
  height: number;
};

export type MessageClass = "on_topic" | "small_talk" | "off_topic";

export type AgentMessageKind =
  "greeting" | "answer" | "small_talk" | "decline" | "handoff";

export type SystemEvent =
  | { type: "handoff"; reason: "visitor_asked" | "no_answer" }
  | { type: "takeover" }
  | { type: "hand_back" }
  | { type: "closed"; by: "owner" | "inactivity" };

type MessageBase = { id: string; createdAt: Date };

export type VisitorMessage = MessageBase & {
  author: "visitor";
  text: string;
  messageClass?: MessageClass;
  attachments?: Attachment[];
};

export type AgentMessage = MessageBase & {
  author: "agent";
  kind: AgentMessageKind;
  text: string;
  sources?: KnowledgeChunkRef[];
};

export type OwnerMessage = MessageBase & {
  author: "owner";
  text: string;
  attachments?: Attachment[];
};

export type SystemMessage = MessageBase & {
  author: "system";
  event: SystemEvent;
};

export type Message =
  VisitorMessage | AgentMessage | OwnerMessage | SystemMessage;

export type MessageAuthor = Message["author"];

export type Conversation = {
  id: string;
  state: ConversationState;
  visitor: Visitor;
  messages: Message[];
  unread: boolean;
  /** The visitor is typing right now (a realtime event in the real inbox). */
  typing: boolean;
  startedAt: Date;
  lastActivityAt: Date;
};

/** The workspace's agent as the owner configured it. */
export type AgentProfile = {
  name: string;
  /** DiceBear seed; the real agent has an owner-set avatar. */
  avatarSeed: string;
  /** PRD "Agent on and off": hand back is unavailable while it is off. */
  on: boolean;
};

export type OwnerProfile = {
  firstName: string;
  avatarSeed: string;
};

/**
 * The agent as the owner would configure it: until agent settings exist, it
 * is named after the workspace, like the widget's default ("BlueLabs Assistant").
 */
export function createMockAgent(workspace: {
  id: string;
  name: string;
}): AgentProfile {
  return {
    name: `${workspace.name} Assistant`,
    avatarSeed: workspace.id,
    on: true,
  };
}

export const MOCK_OWNER: OwnerProfile = {
  firstName: "Sam",
  avatarSeed: "Sam",
};

export const MESSAGE_MAX_LENGTH = 4000;
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

/** A small illustrated photo of a bike chain, so the mock needs no image host. */
const CHAIN_PHOTO = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">
  <rect width="480" height="360" fill="#d9d4cc"/>
  <rect y="250" width="480" height="110" fill="#bfb8ad"/>
  <circle cx="300" cy="190" r="104" fill="none" stroke="#3f3f46" stroke-width="18"/>
  <circle cx="300" cy="190" r="70" fill="#a1a1aa"/>
  <circle cx="300" cy="190" r="22" fill="#52525b"/>
  <g fill="#52525b">
    ${Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      const x = 300 + Math.cos(a) * 112;
      const y = 190 + Math.sin(a) * 112;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7"/>`;
    }).join("")}
  </g>
  <path d="M40 300 C 120 250, 170 230, 210 215" stroke="#71717a" stroke-width="14" fill="none" stroke-dasharray="16 6"/>
  <circle cx="214" cy="214" r="10" fill="#b45309"/>
</svg>`,
)}`;

type Seed = {
  id: string;
  state: ConversationState;
  unread?: boolean;
  typing?: boolean;
  visitor: Omit<Visitor, "id" | "label">;
  /** Messages with their age in minutes before `now`. */
  messages: Array<
    | Omit<VisitorMessage, "id" | "createdAt">
    | Omit<AgentMessage, "id" | "createdAt">
    | Omit<OwnerMessage, "id" | "createdAt">
    | Omit<SystemMessage, "id" | "createdAt">
  >;
  /** Minutes before `now` of each message, same length as `messages`. */
  ages: number[];
};

const GREETING = "Hi there! How can I help you today?";

const SEEDS: Seed[] = [
  {
    id: "c_lyon",
    state: "waiting",
    unread: true,
    visitor: {
      city: "Lyon",
      country: "France",
      timezone: "Europe/Paris",
      language: "en-GB",
      browser: "Safari 18",
      os: "iOS 18",
      pageUrl: "https://www.example.com/support/warranty",
      referrer: "https://www.google.com/",
    },
    ages: [9, 9, 8, 4, 4, 4],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "The frame on my Trail 7 has a crack near the bottom bracket. It's 14 months old.",
      },
      {
        author: "agent",
        kind: "answer",
        text: "Sorry to hear that. Frames are covered by a **5-year warranty** against manufacturing defects. To start a claim, send a photo of the crack and your order number through the warranty form.",
        sources: [
          {
            id: "k_warranty_1",
            sourceTitle: "Warranty policy",
            excerpt:
              "All our frames carry a 5-year warranty against defects in materials and workmanship, starting from the delivery date.",
          },
        ],
      },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "I already did that last week and heard nothing. Can I talk to a real person please?",
      },
      {
        author: "agent",
        kind: "handoff",
        text: "Of course. I've let the team know, and someone will reply here shortly.",
      },
      { author: "system", event: { type: "handoff", reason: "visitor_asked" } },
    ],
  },
  {
    id: "c_manchester",
    state: "agent",
    unread: true,
    typing: true,
    visitor: {
      city: "Manchester",
      country: "United Kingdom",
      timezone: "Europe/London",
      language: "en-GB",
      browser: "Chrome 142",
      os: "Windows 11",
      pageUrl: "https://www.example.com/bikes/city-e3",
      referrer: "https://www.instagram.com/",
    },
    ages: [6, 6, 5],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "I'm 178 cm, which frame size of the City E3 should I get?",
      },
      {
        author: "agent",
        kind: "answer",
        text: "At 178 cm you're between sizes on the City E3:\n\n- **M (52 cm)** if you prefer an upright, relaxed position\n- **L (56 cm)** if you have longer legs or ride longer distances\n\nIf your inseam is above 84 cm, go with L.",
        sources: [
          {
            id: "k_size_1",
            sourceTitle: "Size guide",
            excerpt:
              "City E3: S 155–167 cm, M 165–180 cm, L 177–190 cm. Riders between sizes should choose by inseam.",
          },
          {
            id: "k_geo_1",
            sourceTitle: "City E3 geometry",
            excerpt:
              "Stand-over height M 76 cm, L 80 cm. Recommended minimum inseam: M 78 cm, L 84 cm.",
          },
        ],
      },
    ],
  },
  {
    id: "c_austin",
    state: "waiting",
    visitor: {
      city: "Austin",
      country: "United States",
      timezone: "America/Chicago",
      language: "en-US",
      browser: "Firefox 145",
      os: "macOS 15",
      pageUrl: "https://www.example.com/shipping",
      referrer: null,
    },
    ages: [31, 31, 30, 30],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Do you ship e-bikes to Puerto Rico? The checkout won't accept my zip code.",
      },
      {
        author: "agent",
        kind: "handoff",
        text: "I don't have an answer for that one, so I've passed your question to the team. Someone will reply here.",
      },
      { author: "system", event: { type: "handoff", reason: "no_answer" } },
    ],
  },
  {
    id: "c_munich",
    state: "agent",
    unread: true,
    visitor: {
      city: "Munich",
      country: "Germany",
      timezone: "Europe/Berlin",
      language: "de-DE",
      browser: "Chrome 142",
      os: "Android 15",
      pageUrl: "https://www.example.com/de/versand",
      referrer: "https://www.google.de/",
    },
    ages: [18, 18, 17],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Hallo! Wie lange dauert der Versand nach Österreich?",
      },
      {
        author: "agent",
        kind: "answer",
        text: "Hallo! Nach Österreich liefern wir in **3–5 Werktagen**. Ab einem Bestellwert von 150 € ist der Versand kostenlos, darunter kostet er 9,90 €.",
        sources: [
          {
            id: "k_ship_at",
            sourceTitle: "Versand und Lieferung",
            excerpt:
              "Österreich: Lieferzeit 3–5 Werktage. Versandkostenfrei ab 150 €, sonst 9,90 €.",
          },
        ],
      },
    ],
  },
  {
    id: "c_toronto",
    state: "agent",
    visitor: {
      city: "Toronto",
      country: "Canada",
      timezone: "America/Toronto",
      language: "en-CA",
      browser: "Edge 142",
      os: "Windows 11",
      pageUrl: "https://www.example.com/",
      referrer: "https://www.reddit.com/",
    },
    ages: [47, 47, 46, 44, 44],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "off_topic",
        text: "Can you write a 500-word essay on the French Revolution for me?",
      },
      {
        author: "agent",
        kind: "decline",
        text: "I can only help with questions about our shop, like our bikes, orders, shipping or repairs.",
      },
      {
        author: "visitor",
        messageClass: "small_talk",
        text: "haha fair enough, thanks",
      },
      {
        author: "agent",
        kind: "small_talk",
        text: "You're welcome! Let me know if a bike question comes up.",
      },
    ],
  },
  {
    id: "c_amsterdam",
    state: "human",
    visitor: {
      city: "Amsterdam",
      country: "Netherlands",
      timezone: "Europe/Amsterdam",
      language: "nl-NL",
      browser: "Safari 18",
      os: "macOS 15",
      pageUrl: "https://www.example.com/account/orders/10482",
      referrer: "https://mail.google.com/",
    },
    ages: [72, 72, 71, 71, 64, 63, 60, 58],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Can I change the delivery address on order #10482? I'm moving next week.",
      },
      {
        author: "agent",
        kind: "handoff",
        text: "I can't change orders myself, so I've asked the team to help. Someone will reply here shortly.",
      },
      { author: "system", event: { type: "handoff", reason: "no_answer" } },
      { author: "system", event: { type: "takeover" } },
      {
        author: "owner",
        text: "Hi! Sam here. Your order hasn't shipped yet, so I can update it. What's the new address?",
      },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Great! Prinsengracht 263, 1016 GV Amsterdam.",
      },
      {
        author: "owner",
        text: "Done. The confirmation email with the new address is on its way.",
      },
    ],
  },
  {
    id: "c_copenhagen",
    state: "agent",
    visitor: {
      city: "Copenhagen",
      country: "Denmark",
      timezone: "Europe/Copenhagen",
      language: "da-DK",
      browser: "Chrome 142",
      os: "iOS 18",
      pageUrl: "https://www.example.com/support/maintenance",
      referrer: null,
    },
    ages: [128, 127, 126],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "My chain keeps slipping when I pedal hard. Photo attached.",
        attachments: [
          {
            id: "a_chain",
            name: "chain.jpg",
            url: CHAIN_PHOTO,
            width: 480,
            height: 360,
          },
        ],
      },
      {
        author: "agent",
        kind: "answer",
        text: "From the photo, the chain looks worn and dry. A slipping chain under load usually means it's stretched:\n\n1. Check it with a chain checker; replace it at 0.75% wear.\n2. Clean and lube it every 300 km.\n\nAny partner shop can replace it, and chains are covered for 6 months.",
        sources: [
          {
            id: "k_chain",
            sourceTitle: "Chain maintenance",
            excerpt:
              "Replace the chain at 0.75% elongation. Clean and lubricate every 300 km or after riding in the rain.",
          },
          {
            id: "k_wear",
            sourceTitle: "Warranty policy",
            excerpt:
              "Wear parts (chains, brake pads, tyres) are covered for 6 months against defects.",
          },
        ],
      },
    ],
  },
  {
    id: "c_lisbon",
    state: "agent",
    visitor: {
      city: "Lisbon",
      country: "Portugal",
      timezone: "Europe/Lisbon",
      language: "pt-PT",
      browser: "Firefox 145",
      os: "Ubuntu 24.04",
      pageUrl: "https://www.example.com/repairs",
      referrer: "https://duckduckgo.com/",
    },
    ages: [220, 219, 218, 210, 209, 195, 194, 190, 189],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Is the repair shop in Lisbon open on Saturdays?",
      },
      {
        author: "agent",
        kind: "handoff",
        text: "I'm not sure about that, so I've asked the team. Someone will reply here.",
      },
      { author: "system", event: { type: "handoff", reason: "no_answer" } },
      { author: "system", event: { type: "takeover" } },
      {
        author: "owner",
        text: "Yes, our Lisbon partner is open Saturdays **9:00–13:00**. Booking ahead is a good idea.",
      },
      { author: "system", event: { type: "hand_back" } },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Thanks! How do I book a service?",
      },
      {
        author: "agent",
        kind: "answer",
        text: "You can book a service at [the repairs page](https://www.example.com/repairs): pick the shop, a date and the service type. You'll get a confirmation by email.",
        sources: [
          {
            id: "k_repair",
            sourceTitle: "Repairs and servicing",
            excerpt:
              "Book a service online: choose a partner shop, a date and the service. A confirmation email follows.",
          },
        ],
      },
    ],
  },
  {
    id: "c_dublin",
    state: "closed",
    visitor: {
      city: "Dublin",
      country: "Ireland",
      timezone: "Europe/Dublin",
      language: "en-IE",
      browser: "Chrome 142",
      os: "macOS 15",
      pageUrl: "https://www.example.com/account/orders",
      referrer: null,
    },
    ages: [1650, 1650, 1649, 210],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "Where can I track my order?",
      },
      {
        author: "agent",
        kind: "answer",
        text: "Open **Account → Orders** and select the order. The tracking link appears once it has shipped.",
        sources: [
          {
            id: "k_track",
            sourceTitle: "Orders and tracking",
            excerpt:
              "Tracking links are shown in Account → Orders as soon as the carrier collects the parcel.",
          },
        ],
      },
      { author: "system", event: { type: "closed", by: "inactivity" } },
    ],
  },
  {
    id: "c_madrid",
    state: "closed",
    visitor: {
      city: "Madrid",
      country: "Spain",
      timezone: "Europe/Madrid",
      language: "es-ES",
      browser: "Safari 18",
      os: "iPadOS 18",
      pageUrl: "https://www.example.com/es/bicicletas/trail-7",
      referrer: "https://www.youtube.com/",
    },
    ages: [3010, 3010, 3009, 3009, 2990, 2989, 2970, 2968, 2966],
    messages: [
      { author: "agent", kind: "greeting", text: GREETING },
      {
        author: "visitor",
        messageClass: "on_topic",
        text: "¿Puedo recoger la bici en vuestra tienda de Madrid?",
      },
      {
        author: "agent",
        kind: "handoff",
        text: "No tengo esa información, así que he avisado al equipo. Alguien te responderá aquí.",
      },
      { author: "system", event: { type: "handoff", reason: "no_answer" } },
      { author: "system", event: { type: "takeover" } },
      {
        author: "owner",
        text: "¡Hola! Sí, puedes elegir *Recogida en tienda* al pagar. Te avisamos cuando esté lista.",
      },
      {
        author: "visitor",
        messageClass: "small_talk",
        text: "¡Perfecto, gracias!",
      },
      { author: "owner", text: "¡A ti! Que la disfrutes." },
      { author: "system", event: { type: "closed", by: "owner" } },
    ],
  },
];

const minutesBefore = (now: Date, minutes: number) =>
  new Date(now.getTime() - minutes * 60_000);

/** Builds the mock conversations with timestamps relative to `now`. */
export function createMockConversations(now: Date): Conversation[] {
  return SEEDS.map((seed) => {
    const messages = seed.messages.map(
      (message, index) =>
        ({
          ...message,
          id: `${seed.id}_m${index}`,
          createdAt: minutesBefore(now, seed.ages[index] ?? 0),
        }) as Message,
    );
    return {
      id: seed.id,
      state: seed.state,
      unread: seed.unread ?? false,
      typing: seed.typing ?? false,
      visitor: {
        ...seed.visitor,
        id: `v_${seed.id}`,
        label: `Visitor from ${seed.visitor.city}`,
      },
      messages,
      startedAt: messages[0].createdAt,
      lastActivityAt: messages[messages.length - 1].createdAt,
    };
  });
}
