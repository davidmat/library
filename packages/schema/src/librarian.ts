/**
 * The Librarian's surfaces (docs/product-spec.md, "The Librarian" and "Membership"): the activity
 * log with undo, the Bulletin, Acquisitions, Membership and the learned interest profile.
 */
import { z } from "zod";
import { SourceField } from "./periodicals";
import { PublicistSettings } from "./publicist";

export const AgentRole = z.enum(["librarian", "publicist"]);
export type AgentRole = z.infer<typeof AgentRole>;

/**
 * Who took an action in the activity log: an agent role, or an external assistant acting for the
 * owner over MCP (docs/product-spec.md, "External assistants").
 */
export const ActivityRole = z.enum(["librarian", "publicist", "assistant"]);
export type ActivityRole = z.infer<typeof ActivityRole>;

/** How an action reached the library, for actions that did not come from an agent run. */
export const McpOrigin = z.object({
  via: z.literal("mcp"),
  /** The OAuth client the owner authorised. */
  clientId: z.string(),
  /** The name the client gave when it registered; self-asserted unless the client ID is a URL. */
  clientName: z.string(),
});
export type McpOrigin = z.infer<typeof McpOrigin>;

/**
 * How an action arrived when no agent run started it on its own: an outside assistant over MCP
 * (decision 172), or the owner's comment on an Encyclopedia page that told the Librarian to act
 * (decision 227).
 */
export const ActivityOrigin = z.discriminatedUnion("via", [
  McpOrigin,
  z.object({ via: z.literal("comment"), commentId: z.string(), pageId: z.string() }),
]);
export type ActivityOrigin = z.infer<typeof ActivityOrigin>;

/** One action an agent role or an external assistant took on the library, with its reason. Every one can be undone. */
export const Activity = z.object({
  id: z.string(),
  role: ActivityRole,
  origin: ActivityOrigin.nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  /** One line for the owner, such as "Moved “Queues” to the Stacks". */
  summary: z.string(),
  reason: z.string(),
  undoneAt: z.number().nullable(),
  createdAt: z.number(),
});
export type Activity = z.infer<typeof Activity>;

export const ActivityList = z.object({
  activities: z.array(Activity),
  next: z.string().nullable(),
});
export type ActivityList = z.infer<typeof ActivityList>;

/** What a Bulletin entry points at. */
export const BulletinRef = z.object({
  type: z.enum(["item", "highlight", "topic", "acquisition", "activity", "entry", "page"]),
  id: z.string(),
  /** A title or quote to show, resolved when the Bulletin is read. */
  label: z.string().nullable().optional(),
});
export type BulletinRef = z.infer<typeof BulletinRef>;

export const BulletinKind = z.enum([
  "insight",
  "connection",
  "change_summary",
  "question",
  "answer",
]);
export type BulletinKind = z.infer<typeof BulletinKind>;

export const BulletinEntry = z.object({
  id: z.string(),
  kind: BulletinKind,
  body: z.string(),
  refs: z.array(BulletinRef),
  reply: z.string().nullable(),
  repliedAt: z.number().nullable(),
  createdAt: z.number(),
});
export type BulletinEntry = z.infer<typeof BulletinEntry>;

export const BulletinList = z.object({
  entries: z.array(BulletinEntry),
  next: z.string().nullable(),
});
export type BulletinList = z.infer<typeof BulletinList>;

/** Body of `POST /bulletin/:id/reply`. */
export const BulletinReply = z.object({ body: z.string().trim().min(1).max(4000) });
export type BulletinReply = z.infer<typeof BulletinReply>;

export const AcquisitionOrigin = z.enum(["periodicals", "reference", "web_search"]);
export type AcquisitionOrigin = z.infer<typeof AcquisitionOrigin>;

export const AcquisitionState = z.enum(["pending", "accepted", "declined", "withdrawn"]);
export type AcquisitionState = z.infer<typeof AcquisitionState>;

/** Content the Librarian suggests. It enters the library only when the owner accepts it. */
export const Acquisition = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  reason: z.string(),
  origin: AcquisitionOrigin,
  entryId: z.string().nullable(),
  highlightId: z.string().nullable(),
  state: AcquisitionState,
  itemId: z.string().nullable(),
  decidedAt: z.number().nullable(),
  createdAt: z.number(),
});
export type Acquisition = z.infer<typeof Acquisition>;

export const AcquisitionList = z.object({ acquisitions: z.array(Acquisition) });
export type AcquisitionList = z.infer<typeof AcquisitionList>;

/** Answer of `POST /acquisitions/:id/accept`. */
export const AcquisitionAccepted = z.object({ acquisition: Acquisition, itemId: z.string() });
export type AcquisitionAccepted = z.infer<typeof AcquisitionAccepted>;

/** How freely the Librarian acts and suggests. */
export const Boldness = z.enum(["cautious", "balanced", "bold"]);
export type Boldness = z.infer<typeof Boldness>;

/** Structured Membership settings. Missing values take their defaults. */
export const MembershipSettings = z.object({
  /** Subjects the owner wants more of, in their words. */
  interests: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  /** Subjects, sites or authors never to suggest. */
  exclusions: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  boldness: Boldness.default("balanced"),
  bulletinFrequency: z.enum(["daily", "weekly"]).default("daily"),
  /** At most one push notification a day, off by default (decision 39). */
  pushNotifications: z.boolean().default(false),
  /** Account-level settings of source connectors, by connector kind (decision 147). */
  connectors: z.record(z.string(), z.record(z.string(), z.string().max(2000))).default({}),
  /** The Publicist's own section (product spec, "The Publicist"). */
  publicist: PublicistSettings.prefault({}),
});
export type MembershipSettings = z.infer<typeof MembershipSettings>;

export const Membership = z.object({
  settings: MembershipSettings,
  /** The monthly model budget in euros (decision 32). */
  budgetEur: z.number().nonnegative(),
  /** Notes to the Librarian: free text loaded on every run. */
  notes: z.string(),
  /** Connectors with account-level settings, with their forms. */
  connectorSections: z.array(
    z.object({ kind: z.string(), label: z.string(), fields: z.array(SourceField) }),
  ),
  updatedAt: z.number().nullable(),
});
export type Membership = z.infer<typeof Membership>;

/** Body of `PATCH /membership`. */
export const MembershipUpdate = z
  .object({
    settings: MembershipSettings.partial(),
    budgetEur: z.number().nonnegative().max(10_000),
    notes: z.string().max(20_000),
  })
  .partial()
  .refine((u) => Object.keys(u).length > 0, "nothing to update");
export type MembershipUpdate = z.infer<typeof MembershipUpdate>;

export const InterestKind = z.enum(["topic", "author", "site"]);
export type InterestKind = z.infer<typeof InterestKind>;

/** One line of the learned interest profile. Weights run from -1 (avoid) to 1 (most wanted). */
export const Interest = z.object({
  id: z.string(),
  kind: InterestKind,
  key: z.string(),
  /** Learned from what the owner saves, reads, highlights, accepts, declines and dismisses. */
  learned: z.number(),
  /** How many behaviour events the learned weight rests on. */
  evidence: z.number().int(),
  /** Added by the Librarian when the owner steered it. */
  adjustment: z.number(),
  /** The owner's correction; when set it is the weight. */
  correction: z.number().nullable(),
  /** The weight the Librarian uses. */
  weight: z.number(),
  updatedAt: z.number(),
});
export type Interest = z.infer<typeof Interest>;

export const InterestProfile = z.object({ interests: z.array(Interest) });
export type InterestProfile = z.infer<typeof InterestProfile>;

/** Body of `PUT /interests`: the owner corrects one line, adds one, or (null) clears a correction. */
export const InterestCorrection = z.object({
  kind: InterestKind,
  key: z.string().trim().min(1).max(200),
  correction: z.number().min(-1).max(1).nullable(),
});
export type InterestCorrection = z.infer<typeof InterestCorrection>;

/** Body of `POST /librarian/ask`. */
export const AskLibrarian = z.object({ question: z.string().trim().min(1).max(2000) });
export type AskLibrarian = z.infer<typeof AskLibrarian>;

/** Something an answer rests on. */
export const Citation = z.object({
  type: z.enum(["item", "highlight"]),
  id: z.string(),
  itemId: z.string(),
  title: z.string().nullable(),
  /** The highlighted passage, for a highlight. */
  quote: z.string().nullable(),
});
export type Citation = z.infer<typeof Citation>;

export const LibrarianAnswer = z.object({
  answer: z.string(),
  citations: z.array(Citation),
});
export type LibrarianAnswer = z.infer<typeof LibrarianAnswer>;
