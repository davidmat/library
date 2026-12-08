/** A complete `Api` for component tests: every call succeeds with an empty answer unless overridden. */

import { vi } from "vitest";
import type { Api } from "./api";

export function emptyApi(): Api {
  const fail = (name: string) =>
    vi.fn(async () => {
      throw new Error(`${name} not expected in this test`);
    });
  return {
    me: vi.fn(async () => null),
    upload: fail("upload"),
    media: fail("media"),
    requestTranscript: vi.fn(async () => {}),
    requestVisualPass: vi.fn(async () => {}),
    layout: fail("layout"),
    file: fail("file"),
    listItems: vi.fn(async () => ({ items: [], next: null })),
    save: fail("save"),
    getItem: fail("getItem"),
    getContent: fail("getContent"),
    saveProgress: fail("saveProgress"),
    opened: vi.fn(async () => {}),
    listHighlights: vi.fn(async () => ({ highlights: [], notes: [] })),
    createHighlight: fail("createHighlight"),
    deleteHighlight: vi.fn(async () => {}),
    addNote: fail("addNote"),
    editNote: fail("editNote"),
    deleteNote: vi.fn(async () => {}),
    updateItem: fail("updateItem"),
    getEnrichment: vi.fn(async (itemId: string) => ({
      itemId,
      summary: null,
      keyPoints: [],
      whyItMatters: null,
      tags: [],
      topics: [],
    })),
    itemLinks: vi.fn(async () => ({ links: [] })),
    dismissLink: vi.fn(async () => {}),
    listCollections: vi.fn(async () => ({ collections: [] })),
    createCollection: fail("createCollection"),
    getCollection: fail("getCollection"),
    updateCollection: fail("updateCollection"),
    deleteCollection: vi.fn(async () => {}),
    itemCollections: vi.fn(async () => []),
    setItemCollections: vi.fn(async (_itemId: string, ids: string[]) => ids),
    removeFromCollection: vi.fn(async () => {}),
    search: vi.fn(async () => ({ results: [], meaning: true })),
    topics: vi.fn(async () => ({ topics: [] })),
    topic: fail("topic"),
    concepts: vi.fn(async () => ({ conceptPages: [] })),
    concept: fail("concept"),
    usage: fail("usage"),
    connectors: vi.fn(async () => ({ connectors: [] })),
    sources: vi.fn(async () => ({ sources: [] })),
    subscribe: fail("subscribe"),
    unsubscribe: vi.fn(async () => {}),
    checkSource: vi.fn(async () => {}),
    entries: vi.fn(async () => ({ entries: [], next: null })),
    saveEntry: fail("saveEntry"),
    register: fail("register"),
    signIn: fail("signIn"),
    signOut: vi.fn(async () => {}),
  };
}
