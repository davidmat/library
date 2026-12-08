/**
 * The Library API, called from the service worker. The extension holds no token of its own: it
 * has host permission for the API, so Chrome sends the session cookie the web app's sign-in set
 * (decision 114), and the API accepts the extension's chrome-extension:// origin.
 */
import { ApiError, createClient, unwrap } from "@library/api-client";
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
import { API_URL } from "./config";

export { ApiError };

// Every call goes through the generated client (decision 204); answers are still checked with the
// schemas, so a changed API fails loudly here rather than deep in the extension.
const client = createClient(API_URL, { fetch: (request: Request) => fetch(request) });
const id = (value: string) => ({ params: { path: { id: value } } });

export const api = {
  save: async (url: string, html?: string) =>
    SaveResponse.parse(
      await unwrap(client.POST("/items", { body: html ? { url, html } : { url } })),
    ),
  highlights: async (itemId: string) =>
    ItemHighlights.parse(await unwrap(client.GET("/items/{id}/highlights", id(itemId)))),
  createHighlight: async (
    itemId: string,
    selector: { quote: string; prefix: string; suffix: string },
  ) =>
    HighlightCreated.parse(
      await unwrap(client.POST("/items/{id}/highlights", { ...id(itemId), body: selector })),
    ),
  /** Collections; for an item (and the page's title), with suggestions (decision 200). */
  collections: async (forItem?: string, title?: string) =>
    CollectionList.parse(
      await unwrap(
        client.GET("/collections", {
          params: { query: forItem ? { for: forItem, ...(title ? { title } : {}) } : {} },
        }),
      ),
    ),
  createCollection: async (name: string) =>
    Collection.parse(await unwrap(client.POST("/collections", { body: { name } }))),
  itemCollections: async (itemId: string) =>
    ItemCollections.parse(await unwrap(client.GET("/items/{id}/collections", id(itemId)))),
  setItemCollections: async (itemId: string, collectionIds: string[]) =>
    ItemCollections.parse(
      await unwrap(
        client.PUT("/items/{id}/collections", { ...id(itemId), body: { collectionIds } }),
      ),
    ),
  addNote: async (itemId: string, body: string) =>
    Note.parse(
      await unwrap(client.POST("/notes", { body: { targetType: "item", targetId: itemId, body } })),
    ),
  changes: async (cursor: number) =>
    ChangePage.parse(
      await unwrap(client.GET("/changes", { params: { query: { cursor, limit: 500 } } })),
    ),
};
