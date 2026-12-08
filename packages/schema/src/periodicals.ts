/**
 * Periodicals (docs/product-spec.md, "Periodicals"): subscriptions to Sources, whose Entries are
 * not items until saved. A Source belongs to a connector (packages/sources); everything here is
 * the same for every connector kind.
 */
import { z } from "zod";

/** One field of a connector's subscription form, rendered by clients without knowing the connector. */
export const SourceField = z.object({
  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/),
  label: z.string(),
  type: z.enum(["url", "text"]),
  required: z.boolean(),
  placeholder: z.string().optional(),
  help: z.string().optional(),
});
export type SourceField = z.infer<typeof SourceField>;

/** A kind of Source the library can subscribe to. */
export const ConnectorInfo = z.object({
  kind: z.string(),
  label: z.string(),
  description: z.string(),
  fields: z.array(SourceField),
  /** Settings that belong to the account, not one subscription; shown in Membership. */
  accountFields: z.array(SourceField).optional(),
});
export type ConnectorInfo = z.infer<typeof ConnectorInfo>;

/** Body of `GET /connectors`. */
export const ConnectorList = z.object({ connectors: z.array(ConnectorInfo) });
export type ConnectorList = z.infer<typeof ConnectorList>;

/** Body of `POST /sources`: the connector and its subscription form's values. */
export const Subscribe = z.object({
  kind: z.string().min(1).max(40),
  settings: z.record(z.string(), z.string().max(2000)),
});
export type Subscribe = z.infer<typeof Subscribe>;

/**
 * Whether checks work: `pending` until the first check, `failing` after a failed one (the
 * Source is checked again later, less often).
 */
export const SourceStatus = z.enum(["pending", "ok", "failing"]);
export type SourceStatus = z.infer<typeof SourceStatus>;

export const Source = z.object({
  id: z.string(),
  kind: z.string(),
  address: z.string(),
  title: z.string().nullable(),
  /** The site the Source belongs to, when it names one. */
  siteUrl: z.string().nullable(),
  settings: z.record(z.string(), z.string()),
  status: SourceStatus,
  /** Why the last check failed. */
  error: z.string().nullable(),
  lastCheckedAt: z.number().nullable(),
  nextCheckAt: z.number(),
  /** Entries not yet saved, promoted or expired. */
  unreadCount: z.number().int().nonnegative(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Source = z.infer<typeof Source>;

/** Body of `GET /sources`. */
export const SourceList = z.object({ sources: z.array(Source) });
export type SourceList = z.infer<typeof SourceList>;

/**
 * Where an Entry is (docs/data-model.md, "Periodicals"): `read` means read by the Librarian.
 * Unread and read Entries expire 30 days after they arrive unless saved or promoted.
 */
export const EntryState = z.enum(["unread", "read", "promoted", "saved", "expired"]);
export type EntryState = z.infer<typeof EntryState>;

export const Entry = z.object({
  id: z.string(),
  sourceId: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  author: z.string().nullable(),
  publishedAt: z.number().nullable(),
  /** A short plain-text summary. */
  summary: z.string().nullable(),
  state: EntryState,
  /** The item made when the Entry was saved. */
  itemId: z.string().nullable(),
  expiresAt: z.number(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Entry = z.infer<typeof Entry>;

/** Body of `GET /entries`: newest first; `next` is the cursor of the following page. */
export const EntryList = z.object({ entries: z.array(Entry), next: z.string().nullable() });
export type EntryList = z.infer<typeof EntryList>;

/** Query of `GET /entries`. Without `state`, every Entry that has not expired. */
export const EntryQuery = z.object({
  source: z.string().optional(),
  state: EntryState.optional(),
  before: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type EntryQuery = z.infer<typeof EntryQuery>;

/** Body of `POST /entries/:id/save`: the Entry and the item it became. */
export const EntrySaved = z.object({ entry: Entry, itemId: z.string() });
export type EntrySaved = z.infer<typeof EntrySaved>;
