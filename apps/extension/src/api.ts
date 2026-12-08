/**
 * The Library API, called from the service worker. The extension holds no token of its own: it
 * has host permission for the API, so Chrome sends the session cookie the web app's sign-in set
 * (decision 114), and the API accepts the extension's chrome-extension:// origin.
 */
import {
  ChangePage,
  Collection,
  CollectionList,
  HighlightCreated,
  ItemCollections,
  ItemHighlights,
  Note,
  SaveResponse,
} from "@library/schema";
import type { z } from "zod";
import { API_URL } from "./config";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T extends z.ZodType>(
  schema: T,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<z.infer<T>> {
  const response = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: init.body === undefined ? {} : { "Content-Type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(response.status, body?.error ?? `${response.status} ${response.statusText}`);
  }
  return schema.parse(await response.json());
}

export const api = {
  save: (url: string, html?: string) =>
    call(SaveResponse, "/items", { method: "POST", body: html ? { url, html } : { url } }),
  highlights: (itemId: string) => call(ItemHighlights, `/items/${itemId}/highlights`),
  createHighlight: (itemId: string, selector: { quote: string; prefix: string; suffix: string }) =>
    call(HighlightCreated, `/items/${itemId}/highlights`, { method: "POST", body: selector }),
  /** Collections; for an item (and the page's title), with suggestions (decision 199). */
  collections: (forItem?: string, title?: string) =>
    call(
      CollectionList,
      forItem
        ? `/collections?${new URLSearchParams({ for: forItem, ...(title ? { title } : {}) })}`
        : "/collections",
    ),
  createCollection: (name: string) =>
    call(Collection, "/collections", { method: "POST", body: { name } }),
  itemCollections: (itemId: string) => call(ItemCollections, `/items/${itemId}/collections`),
  setItemCollections: (itemId: string, collectionIds: string[]) =>
    call(ItemCollections, `/items/${itemId}/collections`, {
      method: "PUT",
      body: { collectionIds },
    }),
  addNote: (itemId: string, body: string) =>
    call(Note, "/notes", { method: "POST", body: { targetType: "item", targetId: itemId, body } }),
  changes: (cursor: number) => call(ChangePage, `/changes?cursor=${cursor}&limit=500`),
};
