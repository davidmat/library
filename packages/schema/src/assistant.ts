/**
 * The internal API between the MCP Worker and the API Worker (docs/architecture.md, "MCP";
 * decision 183). The API Worker implements it as the `AssistantService` entrypoint; the MCP Worker
 * reaches it through a Service Binding, so it is never on the public internet.
 *
 * The MCP Worker speaks MCP and OAuth to outside assistants and holds no library data. The API
 * Worker owns the data and its rules: every method is scoped to the user named, and every change
 * is logged with its origin and undo steps (decision 172). There is no method that archives,
 * dismisses or deletes (decision 44).
 */
import type { ItemType } from "./library";

/** Who is asking: the user a token was issued to and the client it was issued for. */
export interface AssistantCaller {
  userId: string;
  clientId: string;
  clientName: string;
}

/** A refusal the assistant is shown, such as "no such item". */
export interface AssistantRefusal {
  error: string;
}

export interface AssistantSearchResult {
  kind: string;
  id: string;
  itemId: string | null;
  title: string | null;
  snippet: string;
}

export interface AssistantItem {
  id: string;
  type: string;
  title: string | null;
  url: string;
  author: string | null;
  site: string | null;
  status: string;
  progress: string;
  savedAt: string;
  summary: string | null;
  keyPoints: string[];
  tags: string[];
  topics: string[];
  collections: { id: string; name: string }[];
  /** The part of the text asked for, or null when the item has no text yet. */
  text: string | null;
  textLength: number;
  nextOffset: number | null;
}

export interface AssistantItemHighlights {
  itemId: string;
  highlights: { id: string; quote: string; note: string | null; createdAt: string }[];
  notes: { id: string; body: string; createdAt: string }[];
}

export interface AssistantRecentHighlights {
  highlights: {
    id: string;
    itemId: string;
    itemTitle: string;
    quote: string;
    note: string | null;
    createdAt: string;
  }[];
}

/** The signed-in Library user a sign-in hand-off names. */
export interface AssistantSignIn {
  userId: string;
  name: string;
}

/** The methods the API Worker's `AssistantService` entrypoint offers the MCP Worker. */
export interface AssistantApi {
  /**
   * The user a sign-in hand-off names (`GET /assistant-sign-in` on the API), when the ticket was
   * issued for this authorisation request and has not expired or been used. `consume` spends it.
   */
  signIn(ticket: string, authorizeUrl: string, consume: boolean): Promise<AssistantSignIn | null>;
  /** Whether the user still exists: a removed user's tokens stop working at once. */
  userActive(userId: string): Promise<boolean>;

  search(
    userId: string,
    query: { query: string; type?: ItemType | undefined; limit?: number | undefined },
  ): Promise<{ results: AssistantSearchResult[] }>;
  readItem(
    userId: string,
    query: { itemId: string; offset?: number | undefined; maxLength?: number | undefined },
  ): Promise<AssistantItem | AssistantRefusal>;
  readHighlights(
    userId: string,
    query: { itemId?: string | undefined; limit?: number | undefined },
  ): Promise<AssistantItemHighlights | AssistantRecentHighlights | AssistantRefusal>;
  listCollections(userId: string): Promise<{ collections: { id: string; name: string }[] }>;

  save(
    caller: AssistantCaller,
    input: { url: string; reason?: string | undefined },
  ): Promise<{ itemId: string; status: string; alreadySaved: boolean } | AssistantRefusal>;
  tag(
    caller: AssistantCaller,
    input: { itemId: string; tags: string[]; reason?: string | undefined },
  ): Promise<{ summary: string } | AssistantRefusal>;
  highlight(
    caller: AssistantCaller,
    input: {
      itemId: string;
      quote: string;
      prefix?: string | undefined;
      suffix?: string | undefined;
      note?: string | undefined;
      reason?: string | undefined;
    },
  ): Promise<{ highlightId: string; noteId: string | null } | AssistantRefusal>;
  annotate(
    caller: AssistantCaller,
    input: { target: "item" | "highlight"; id: string; note: string; reason?: string | undefined },
  ): Promise<{ noteId: string } | AssistantRefusal>;
  addToCollection(
    caller: AssistantCaller,
    input: { itemId: string; collection: string; reason?: string | undefined },
  ): Promise<{ collectionId: string; createdCollection: boolean } | AssistantRefusal>;
}
