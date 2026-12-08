import { z } from "zod";
import { Block, ExtractorInfo } from "./content";

/** Where an item is in the ingestion pipeline. */
export const ItemStatus = z.enum(["queued", "extracting", "ready", "failed"]);
export type ItemStatus = z.infer<typeof ItemStatus>;

/** How far the owner is through an item (docs/product-spec.md, "The item model"). */
export const Progress = z.enum(["unread", "in_progress", "done"]);
export type Progress = z.infer<typeof Progress>;

/** What kind of thing an item is (docs/product-spec.md, "The item model"). */
export const ItemType = z.enum([
  "article",
  "video",
  "audio",
  "tweet",
  "pdf",
  "epub",
  "repo",
  "tool",
]);
export type ItemType = z.infer<typeof ItemType>;

/** Where an item is in enrichment (summary, tags, Topics, embedding, queue default, triage). */
export const EnrichmentStatus = z.enum(["pending", "running", "done", "skipped", "failed"]);
export type EnrichmentStatus = z.infer<typeof EnrichmentStatus>;

export const Item = z.object({
  id: z.string(),
  type: ItemType,
  url: z.string(),
  title: z.string().nullable(),
  author: z.string().nullable(),
  site: z.string().nullable(),
  language: z.string().nullable(),
  status: ItemStatus,
  /** Why processing failed, when status is "failed". */
  error: z.string().nullable(),
  progress: Progress,
  /** Where the owner stopped reading: an offset in the content's text model (packages/reader). */
  readingOffset: z.number().int().nonnegative().nullable(),
  /** Share of the item read, from 0 to 1. */
  readingFraction: z.number().min(0).max(1),
  /** In the queue: a default the system sets from type and content, until the owner sets it. */
  queued: z.boolean(),
  /** How strongly enrichment suggests reading it soon, from 0 to 1; null until enriched. */
  triageScore: z.number().min(0).max(1).nullable(),
  /** Never used by the Publicist (decision 50). */
  notForPublication: z.boolean(),
  /** No content is sent to model providers (decision 33). */
  doNotProcess: z.boolean(),
  enrichment: EnrichmentStatus,
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Item = z.infer<typeof Item>;

/** Body of `PATCH /items/:id`: properties the owner sets. */
export const ItemUpdate = z
  .object({
    queued: z.boolean(),
    notForPublication: z.boolean(),
    doNotProcess: z.boolean(),
  })
  .partial()
  .refine((u) => Object.keys(u).length > 0, "nothing to update");
export type ItemUpdate = z.infer<typeof ItemUpdate>;

/** Body of `POST /items`. `html` is the rendered page as the client saw it, when it has one. */
export const SaveRequest = z.object({
  url: z.url({ protocol: /^https?$/ }),
  html: z.string().min(1).max(20_000_000).optional(),
});
export type SaveRequest = z.infer<typeof SaveRequest>;

export const SaveResponse = z.object({ id: z.string(), type: ItemType, status: ItemStatus });
export type SaveResponse = z.infer<typeof SaveResponse>;

/** Body of `GET /items?limit=N&before=CURSOR`, newest first. Pass `next` as `before` for the next page. */
export const ItemList = z.object({ items: z.array(Item), next: z.string().nullable() });
export type ItemList = z.infer<typeof ItemList>;

/** Body of `GET /items/:id/content`: the canonical content. */
export const ItemContent = z.object({
  itemId: z.string(),
  blocks: z.array(Block),
  extractor: ExtractorInfo,
  quality: z.number(),
});
export type ItemContent = z.infer<typeof ItemContent>;

/** Body of `PUT /items/:id/progress`. Without `progress`, it follows `fraction` and never goes back. */
export const ProgressUpdate = z.object({
  offset: z.number().int().nonnegative(),
  fraction: z.number().min(0).max(1),
  progress: Progress.optional(),
});
export type ProgressUpdate = z.infer<typeof ProgressUpdate>;

/** A span of the content's text model, end exclusive. */
export const Position = z
  .object({ start: z.number().int().nonnegative(), end: z.number().int().positive() })
  .refine((p) => p.end > p.start, "end must be after start");
export type Position = z.infer<typeof Position>;

/**
 * A marked passage. `quote` is the exact text from the canonical content (code keeps its line
 * breaks and indentation); `prefix` and `suffix` are the text around it. `position` is null when
 * regenerated content no longer contains the passage: the highlight is kept and listed.
 */
export const Highlight = z.object({
  id: z.string(),
  itemId: z.string(),
  quote: z.string().min(1),
  prefix: z.string(),
  suffix: z.string(),
  position: Position.nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Highlight = z.infer<typeof Highlight>;

/** Body of `POST /items/:id/highlights`. Without a position, the server finds the quote. */
export const CreateHighlight = z.object({
  quote: z.string().min(1).max(100_000),
  prefix: z.string().max(1000).default(""),
  suffix: z.string().max(1000).default(""),
  position: Position.optional(),
  note: z.string().trim().min(1).max(50_000).optional(),
});
export type CreateHighlight = z.input<typeof CreateHighlight>;

/** Response of `POST /items/:id/highlights`. */
export const HighlightCreated = z.object({
  highlight: Highlight,
  note: z.lazy(() => Note).nullable(),
});
export type HighlightCreated = z.infer<typeof HighlightCreated>;

/** What a note is attached to (decision 23). */
export const NoteTarget = z.enum(["item", "highlight", "concept_page"]);
export type NoteTarget = z.infer<typeof NoteTarget>;

/** The owner's writing on a highlight (at most one each), an item or a concept page. */
export const Note = z.object({
  id: z.string(),
  /** The item the note is on or under; null for a note on a concept page. */
  itemId: z.string().nullable(),
  targetType: NoteTarget,
  targetId: z.string(),
  body: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Note = z.infer<typeof Note>;

/** Body of `POST /notes`. */
export const CreateNote = z.object({
  targetType: NoteTarget,
  targetId: z.string().min(1),
  body: z.string().trim().min(1).max(50_000),
});
export type CreateNote = z.infer<typeof CreateNote>;

/** Body of `PATCH /notes/:id`. */
export const UpdateNote = z.object({ body: z.string().trim().min(1).max(50_000) });
export type UpdateNote = z.infer<typeof UpdateNote>;

/** Body of `GET /items/:id/highlights`: every highlight of an item and every note on it or them. */
export const ItemHighlights = z.object({ highlights: z.array(Highlight), notes: z.array(Note) });
export type ItemHighlights = z.infer<typeof ItemHighlights>;

/** A manual grouping of items, many-to-many (docs/product-spec.md, "Collection"). */
export const Collection = z.object({
  id: z.string(),
  name: z.string(),
  notForPublication: z.boolean(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Collection = z.infer<typeof Collection>;

/** Body of `GET /collections`: most recently used first, so clients can offer them as chips. */
export const CollectionList = z.object({ collections: z.array(Collection) });
export type CollectionList = z.infer<typeof CollectionList>;

/** Body of `POST /collections`. */
export const CreateCollection = z.object({ name: z.string().trim().min(1).max(100) });
export type CreateCollection = z.infer<typeof CreateCollection>;

/** Body of `PATCH /collections/:id`. */
export const CollectionUpdate = z
  .object({ name: z.string().trim().min(1).max(100), notForPublication: z.boolean() })
  .partial()
  .refine((u) => Object.keys(u).length > 0, "nothing to update");
export type CollectionUpdate = z.infer<typeof CollectionUpdate>;

/** Body of `GET /collections/:id`: the Collection and its items, most recently added first. */
export const CollectionDetail = z.object({ collection: Collection, items: z.array(Item) });
export type CollectionDetail = z.infer<typeof CollectionDetail>;

/** Body of `POST /collections/:id/items`. */
export const AddToCollection = z.object({ itemId: z.string().min(1) });
export type AddToCollection = z.infer<typeof AddToCollection>;

/** Body of `PUT /items/:id/collections`: the complete set of Collections the item is in. */
export const ItemCollections = z.object({ collectionIds: z.array(z.string()).max(100) });
export type ItemCollections = z.infer<typeof ItemCollections>;

/** Entities whose mutations are recorded in the change log. */
export const SyncedEntity = z.enum([
  "item",
  "snapshot",
  "content",
  "highlight",
  "note",
  "collection",
  "collection_item",
  "rendition",
  "tag",
  "item_tag",
  "topic",
  "item_topic",
  "link",
  "concept_page",
]);
export type SyncedEntity = z.infer<typeof SyncedEntity>;

/**
 * One row of the change log. `fields` holds the new value of every field the mutation set
 * (field-level, so clients can resolve conflicts by last write per field).
 */
export const Change = z.object({
  cursor: z.number().int().positive(),
  entity: SyncedEntity,
  id: z.string(),
  op: z.enum(["upsert", "delete"]),
  fields: z.record(z.string(), z.unknown()),
  at: z.number(),
});
export type Change = z.infer<typeof Change>;

/** Body of `GET /changes?cursor=N`. Pull again with `cursor` until `more` is false. */
export const ChangePage = z.object({
  changes: z.array(Change),
  cursor: z.number().int().nonnegative(),
  more: z.boolean(),
});
export type ChangePage = z.infer<typeof ChangePage>;

export const Me = z.object({ id: z.string(), name: z.string() });
export type Me = z.infer<typeof Me>;
