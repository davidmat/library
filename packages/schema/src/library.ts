import { z } from "zod";
import { Block, ExtractorInfo, TimeRange } from "./content";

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
  /** Place in the queue from the Librarian's daily review, 1 first; null until ranked. */
  queueRank: z.number().int().positive().nullable(),
  /** Dismissed rather than kept (the item model). It stays in the library and in search. */
  dismissed: z.boolean(),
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
    dismissed: z.boolean(),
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

/** File types that can be uploaded (docs/product-spec.md, "Capture"), by media type. */
export const UPLOAD_TYPES = {
  "application/pdf": "pdf",
  "application/epub+zip": "epub",
} as const satisfies Record<string, ItemType>;
export type UploadMediaType = keyof typeof UPLOAD_TYPES;
/** The largest upload the API takes (Workers accept request bodies up to 100 MB). */
export const MAX_UPLOAD_BYTES = 95 * 1024 * 1024;

export const SaveResponse = z.object({ id: z.string(), type: ItemType, status: ItemStatus });
export type SaveResponse = z.infer<typeof SaveResponse>;

/** What plays an item's media, for `GET /items/:id/media`. */
export const MediaPlayer = z.discriminatedUnion("kind", [
  /** A YouTube video, played in YouTube's embedded player. */
  z.object({ kind: z.literal("youtube"), videoId: z.string() }),
  /** An audio or video file, played from `src` (the API's copy, or the original address). */
  z.object({ kind: z.enum(["audio", "video"]), src: z.string() }),
]);
export type MediaPlayer = z.infer<typeof MediaPlayer>;

/** State of a media stage: not asked for, waiting or running, finished, or failed. */
export const MediaStageStatus = z.enum(["none", "pending", "done", "failed"]);
export type MediaStageStatus = z.infer<typeof MediaStageStatus>;

/** One stretch of what the visual pass saw: on-screen text, slides, code, diagrams, demos. */
export const VisualScene = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  text: z.string(),
});
export type VisualScene = z.infer<typeof VisualScene>;

/** Body of `GET /items/:id/media`: the player, the transcript's state and the visual pass. */
export const ItemMedia = z.object({
  itemId: z.string(),
  player: MediaPlayer.nullable(),
  transcript: z.object({
    status: MediaStageStatus,
    /** Where the transcript came from: the platform's captions, or a model. */
    source: z.enum(["captions", "transcribe", "watch"]).nullable(),
    error: z.string().nullable(),
  }),
  visual: z.object({
    status: MediaStageStatus,
    scenes: z.array(VisualScene),
    error: z.string().nullable(),
  }),
});
export type ItemMedia = z.infer<typeof ItemMedia>;

/**
 * Text positions on a PDF's pages (`GET /items/:id/layout`). Each span is a run of the text model
 * (`o` its start, `l` its length) and its box on the page, as fractions of the page size.
 */
export const PdfSpan = z.object({
  o: z.number().int().nonnegative(),
  l: z.number().int().positive(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
});
export type PdfSpan = z.infer<typeof PdfSpan>;

export const PdfLayout = z.object({
  pages: z.array(
    z.object({
      /** Page size in PDF points, for the aspect ratio. */
      width: z.number().positive(),
      height: z.number().positive(),
      spans: z.array(PdfSpan),
    }),
  ),
});
export type PdfLayout = z.infer<typeof PdfLayout>;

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
 * A rectangle on a PDF page: page index from 0, and position and size as fractions of the page's
 * width and height, measured from its top left corner.
 */
export const PageRect = z.object({
  page: z.number().int().nonnegative(),
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
});
export type PageRect = z.infer<typeof PageRect>;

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
  /** In a video or audio transcript: the part of the media the passage is spoken in. */
  time: TimeRange.nullable(),
  /** In a PDF: where the passage is drawn on the original pages. */
  rects: z.array(PageRect).nullable(),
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

/**
 * Body of `GET /collections`: most recently used first, so clients can offer them as chips. With
 * `?for=<item>`, `suggested` names up to three that fit the item, best first (decision 199).
 */
export const CollectionList = z.object({
  collections: z.array(Collection),
  suggested: z.array(z.string()).default([]),
});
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
  "relation_type",
  "concept_page",
  "source",
  "entry",
  "activity",
  "bulletin_entry",
  "acquisition",
  "membership",
  "interest",
  "pitch",
  "draft",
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

export const Me = z.object({
  id: z.string(),
  name: z.string(),
  /** Admins see the admin page (decision 179). */
  admin: z.boolean().default(false),
});
export type Me = z.infer<typeof Me>;
