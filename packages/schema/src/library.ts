import { z } from "zod";
import { Block, ExtractorInfo } from "./content";

/** Where an item is in the ingestion pipeline. */
export const ItemStatus = z.enum(["queued", "extracting", "ready", "failed"]);
export type ItemStatus = z.infer<typeof ItemStatus>;

export const Item = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string().nullable(),
  author: z.string().nullable(),
  site: z.string().nullable(),
  language: z.string().nullable(),
  status: ItemStatus,
  /** Why processing failed, when status is "failed". */
  error: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Item = z.infer<typeof Item>;

/** Body of `POST /items`. `html` is the rendered page as the client saw it, when it has one. */
export const SaveRequest = z.object({
  url: z.url({ protocol: /^https?$/ }),
  html: z.string().min(1).max(20_000_000).optional(),
});
export type SaveRequest = z.infer<typeof SaveRequest>;

export const SaveResponse = z.object({ id: z.string(), status: ItemStatus });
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

/** Entities whose mutations are recorded in the change log. */
export const SyncedEntity = z.enum(["item", "snapshot", "content"]);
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
