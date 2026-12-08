/** Calls to the Library API. The session is an HttpOnly cookie, so every request includes credentials. */
import {
  Acquisition,
  AcquisitionAccepted,
  AcquisitionList,
  type AcquisitionState,
  Activity,
  ActivityList,
  type AiSetting,
  AiSettings,
  type AiWorkload,
  BulletinEntry,
  BulletinList,
  Collection,
  CollectionDetail,
  CollectionList,
  type CollectionUpdate,
  ConceptPage,
  ConceptPageList,
  ConnectorList,
  type CreateDraft,
  CreatedInvite,
  type CreateHighlight,
  type CreateInvite,
  type CreateNote,
  Draft,
  DraftList,
  type DraftUpdate,
  EntryList,
  type EntryQuery,
  EntrySaved,
  type Highlight,
  HighlightCreated,
  Interest,
  type InterestKind,
  InterestProfile,
  Invite,
  InviteList,
  Item,
  ItemCollections,
  ItemContent,
  ItemEnrichment,
  ItemHighlights,
  ItemList,
  ItemMedia,
  ItemsOfTopic,
  type ItemUpdate,
  LibrarianAnswer,
  LinkList,
  Me,
  Membership,
  type MembershipUpdate,
  Note,
  PdfLayout,
  Pitch,
  PitchList,
  type ProgressUpdate,
  SaveResponse,
  type SearchQuery,
  SearchResponse,
  Source,
  SourceList,
  TopicList,
  UsageSummary,
  WebSearchTrial,
} from "@library/schema";
import {
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Api {
  me(): Promise<Me | null>;
  /** Uploads a PDF or EPUB file. */
  upload(file: File): Promise<SaveResponse>;
  /** The player, transcript state and visual pass of a video or audio item. */
  media(id: string): Promise<ItemMedia>;
  /** Asks for an item's transcript (again). */
  requestTranscript(id: string): Promise<void>;
  /** Asks for the visual pass over a video. */
  requestVisualPass(id: string): Promise<void>;
  /** Where a PDF's text is on its pages. */
  layout(id: string): Promise<PdfLayout>;
  /** An item's stored file (a PDF's original). */
  file(id: string): Promise<ArrayBuffer>;
  /** The library, newest first, or the queue (in the Librarian's order) or the Stacks. */
  listItems(page?: {
    limit?: number;
    before?: string;
    view?: "queue" | "stacks" | "deleted";
  }): Promise<{ items: Item[]; next: string | null }>;
  /** Moves an item to Deleted, where it can be restored. */
  deleteItem(id: string): Promise<void>;
  /** Brings an item back from Deleted. */
  restoreItem(id: string): Promise<Item>;
  /** Deletes an item in Deleted for good. */
  deleteItemPermanently(id: string): Promise<void>;
  save(url: string): Promise<SaveResponse>;
  getItem(id: string): Promise<Item>;
  getContent(id: string): Promise<ItemContent>;
  /** `keepalive` lets the request finish while the page unloads. */
  saveProgress(id: string, update: ProgressUpdate, keepalive?: boolean): Promise<Item>;
  opened(id: string): Promise<void>;
  listHighlights(itemId: string): Promise<ItemHighlights>;
  createHighlight(
    itemId: string,
    highlight: CreateHighlight,
  ): Promise<{ highlight: Highlight; note: Note | null }>;
  deleteHighlight(id: string): Promise<void>;
  addNote(note: CreateNote): Promise<Note>;
  editNote(id: string, body: string): Promise<Note>;
  deleteNote(id: string): Promise<void>;
  updateItem(id: string, update: ItemUpdate): Promise<Item>;
  getEnrichment(id: string): Promise<ItemEnrichment>;
  itemLinks(id: string): Promise<LinkList>;
  dismissLink(id: string): Promise<void>;
  /** Collections, most recently used first; for an item, with up to three that fit it. */
  listCollections(forItem?: string): Promise<{ collections: Collection[]; suggested?: string[] }>;
  createCollection(name: string): Promise<Collection>;
  getCollection(id: string): Promise<CollectionDetail>;
  updateCollection(id: string, update: CollectionUpdate): Promise<Collection>;
  deleteCollection(id: string): Promise<void>;
  itemCollections(itemId: string): Promise<string[]>;
  setItemCollections(itemId: string, collectionIds: string[]): Promise<string[]>;
  removeFromCollection(collectionId: string, itemId: string): Promise<void>;
  search(query: SearchQuery): Promise<SearchResponse>;
  topics(): Promise<TopicList>;
  topic(id: string): Promise<ItemsOfTopic>;
  concepts(): Promise<ConceptPageList>;
  concept(id: string): Promise<ConceptPage>;
  usage(): Promise<UsageSummary>;
  /** The kinds of source Periodicals can subscribe to, with their forms. */
  connectors(): Promise<ConnectorList>;
  sources(): Promise<SourceList>;
  subscribe(kind: string, settings: Record<string, string>): Promise<Source>;
  unsubscribe(id: string): Promise<void>;
  checkSource(id: string): Promise<void>;
  entries(query?: Partial<EntryQuery>): Promise<EntryList>;
  /** Saves an entry as an item. */
  saveEntry(id: string): Promise<EntrySaved>;
  /** What the Librarian did, newest first, each with its reason. */
  activity(before?: string): Promise<ActivityList>;
  /** Undoes one action of the Librarian. */
  undo(id: string): Promise<Activity>;
  bulletin(before?: string): Promise<BulletinList>;
  /** Replies to a Bulletin entry; the reply reaches the Librarian. */
  reply(id: string, body: string): Promise<BulletinEntry>;
  acquisitions(state?: AcquisitionState): Promise<AcquisitionList>;
  acceptAcquisition(id: string): Promise<AcquisitionAccepted>;
  declineAcquisition(id: string): Promise<Acquisition>;
  /** The admin page's AI settings (admins only). */
  aiSettings(): Promise<AiSettings>;
  setAiSetting(workload: AiWorkload, setting: AiSetting): Promise<AiSettings>;
  resetAiSetting(workload: AiWorkload): Promise<AiSettings>;
  restartReembed(): Promise<AiSettings>;
  tryWebSearch(query: string): Promise<WebSearchTrial>;
  /** Invites (admins only): the link exists only in the answer to `createInvite`. */
  invites(): Promise<InviteList>;
  createInvite(body: CreateInvite): Promise<CreatedInvite>;
  revokeInvite(id: string): Promise<Invite>;
  membership(): Promise<Membership>;
  updateMembership(update: MembershipUpdate): Promise<Membership>;
  /** The learned interest profile. */
  interests(): Promise<InterestProfile>;
  /** Corrects (or with null, clears the correction of) one line of the profile. */
  correctInterest(kind: InterestKind, key: string, correction: number | null): Promise<Interest>;
  /** Asks the Librarian a question about the library. */
  ask(question: string): Promise<LibrarianAnswer>;
  /** The Writing desk: pitches the Librarian has checked. */
  pitches(): Promise<PitchList>;
  dismissPitch(id: string): Promise<Pitch>;
  /** Asks the Publicist for a pitch's starter draft and waits for it. */
  requestDraft(pitchId: string): Promise<Draft>;
  drafts(): Promise<DraftList>;
  draft(id: string): Promise<Draft>;
  createDraft(draft: CreateDraft): Promise<Draft>;
  updateDraft(id: string, update: DraftUpdate): Promise<Draft>;
  deleteDraft(id: string): Promise<void>;
  /** Marks a draft published with its link, or (null) takes that back. */
  publishDraft(id: string, url: string | null): Promise<Draft>;
  register(inviteToken: string, name: string): Promise<Me>;
  signIn(): Promise<Me>;
  signOut(): Promise<void>;
}

export function createApi(
  baseUrl: string,
  webauthn = { startRegistration, startAuthentication },
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Api {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(new URL(path, baseUrl), {
      ...init,
      credentials: "include",
      headers: init.body ? { "Content-Type": "application/json" } : {},
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(response.status, body.error ?? `Request failed (${response.status})`);
    }
    // 204 and 202 answers may have no body.
    const text = response.status === 204 ? "" : await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
  const post = <T>(path: string, body: unknown = {}) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) });
  async function raw(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetchImpl(new URL(path, baseUrl), { ...init, credentials: "include" });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(response.status, body.error ?? `Request failed (${response.status})`);
    }
    return response;
  }

  return {
    async upload(file) {
      const type =
        file.type || (/\.epub$/i.test(file.name) ? "application/epub+zip" : "application/pdf");
      const response = await raw(`/uploads?name=${encodeURIComponent(file.name)}`, {
        method: "POST",
        body: file,
        headers: { "Content-Type": type },
      });
      return SaveResponse.parse(await response.json());
    },
    async media(id) {
      return ItemMedia.parse(await request(`/items/${encodeURIComponent(id)}/media`));
    },
    async requestTranscript(id) {
      await post(`/items/${encodeURIComponent(id)}/transcript`);
    },
    async requestVisualPass(id) {
      await post(`/items/${encodeURIComponent(id)}/visual-pass`);
    },
    async layout(id) {
      return PdfLayout.parse(await request(`/items/${encodeURIComponent(id)}/layout`));
    },
    async file(id) {
      return (await raw(`/items/${encodeURIComponent(id)}/file`)).arrayBuffer();
    },
    async me() {
      try {
        return Me.parse(await request("/me"));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    async listItems(page = {}) {
      const query = new URLSearchParams();
      if (page.limit) query.set("limit", String(page.limit));
      if (page.before) query.set("before", page.before);
      if (page.view) query.set("view", page.view);
      return ItemList.parse(await request(`/items${query.size ? `?${query}` : ""}`));
    },
    async save(url) {
      return SaveResponse.parse(await post("/items", { url }));
    },
    async getItem(id) {
      return Item.parse(await request(`/items/${encodeURIComponent(id)}`));
    },
    async getContent(id) {
      return ItemContent.parse(await request(`/items/${encodeURIComponent(id)}/content`));
    },
    async saveProgress(id, update, keepalive = false) {
      return Item.parse(
        await request(`/items/${encodeURIComponent(id)}/progress`, {
          method: "PUT",
          body: JSON.stringify(update),
          keepalive,
        }),
      );
    },
    async opened(id) {
      await post(`/items/${encodeURIComponent(id)}/opened`);
    },
    async listHighlights(itemId) {
      return ItemHighlights.parse(await request(`/items/${encodeURIComponent(itemId)}/highlights`));
    },
    async createHighlight(itemId, highlight) {
      return HighlightCreated.parse(
        await post(`/items/${encodeURIComponent(itemId)}/highlights`, highlight),
      );
    },
    async deleteItem(id) {
      await request(`/items/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async restoreItem(id) {
      return Item.parse(
        await request(`/items/${encodeURIComponent(id)}/restore`, { method: "POST" }),
      );
    },
    async deleteItemPermanently(id) {
      await request(`/items/${encodeURIComponent(id)}?permanently=true`, { method: "DELETE" });
    },
    async deleteHighlight(id) {
      await request(`/highlights/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async addNote(note) {
      return Note.parse(await post("/notes", note));
    },
    async editNote(id, body) {
      return Note.parse(
        await request(`/notes/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify({ body }),
        }),
      );
    },
    async deleteNote(id) {
      await request(`/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async updateItem(id, update) {
      return Item.parse(
        await request(`/items/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(update),
        }),
      );
    },
    async getEnrichment(id) {
      return ItemEnrichment.parse(await request(`/items/${encodeURIComponent(id)}/enrichment`));
    },
    async itemLinks(id) {
      return LinkList.parse(await request(`/items/${encodeURIComponent(id)}/links`));
    },
    async dismissLink(id) {
      await request(`/links/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ dismissed: true }),
      });
    },
    async listCollections(forItem) {
      const query = forItem ? `?for=${encodeURIComponent(forItem)}` : "";
      return CollectionList.parse(await request(`/collections${query}`));
    },
    async createCollection(name) {
      return Collection.parse(await post("/collections", { name }));
    },
    async getCollection(id) {
      return CollectionDetail.parse(await request(`/collections/${encodeURIComponent(id)}`));
    },
    async updateCollection(id, update) {
      return Collection.parse(
        await request(`/collections/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(update),
        }),
      );
    },
    async deleteCollection(id) {
      await request(`/collections/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async itemCollections(itemId) {
      return ItemCollections.parse(
        await request(`/items/${encodeURIComponent(itemId)}/collections`),
      ).collectionIds;
    },
    async setItemCollections(itemId, collectionIds) {
      return ItemCollections.parse(
        await request(`/items/${encodeURIComponent(itemId)}/collections`, {
          method: "PUT",
          body: JSON.stringify({ collectionIds }),
        }),
      ).collectionIds;
    },
    async removeFromCollection(collectionId, itemId) {
      await request(
        `/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(itemId)}`,
        { method: "DELETE" },
      );
    },
    async search(query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== "") params.set(key, String(value));
      return SearchResponse.parse(await request(`/search?${params}`));
    },
    async topics() {
      return TopicList.parse(await request("/topics"));
    },
    async topic(id) {
      return ItemsOfTopic.parse(await request(`/topics/${encodeURIComponent(id)}`));
    },
    async concepts() {
      return ConceptPageList.parse(await request("/concepts"));
    },
    async concept(id) {
      return ConceptPage.parse(await request(`/concepts/${encodeURIComponent(id)}`));
    },
    async usage() {
      return UsageSummary.parse(await request("/usage"));
    },
    async connectors() {
      return ConnectorList.parse(await request("/connectors"));
    },
    async sources() {
      return SourceList.parse(await request("/sources"));
    },
    async subscribe(kind, settings) {
      return Source.parse(await post("/sources", { kind, settings }));
    },
    async unsubscribe(id) {
      await request(`/sources/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async checkSource(id) {
      await post(`/sources/${encodeURIComponent(id)}/check`);
    },
    async entries(query = {}) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value !== undefined && value !== "") params.set(key, String(value));
      return EntryList.parse(await request(`/entries${params.size ? `?${params}` : ""}`));
    },
    async saveEntry(id) {
      return EntrySaved.parse(await post(`/entries/${encodeURIComponent(id)}/save`));
    },
    async activity(before) {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      return ActivityList.parse(await request(`/activity${query}`));
    },
    async undo(id) {
      return Activity.parse(await post(`/activity/${encodeURIComponent(id)}/undo`));
    },
    async bulletin(before) {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      return BulletinList.parse(await request(`/bulletin${query}`));
    },
    async reply(id, body) {
      return BulletinEntry.parse(await post(`/bulletin/${encodeURIComponent(id)}/reply`, { body }));
    },
    async acquisitions(state) {
      const query = state ? `?state=${state}` : "";
      return AcquisitionList.parse(await request(`/acquisitions${query}`));
    },
    async acceptAcquisition(id) {
      return AcquisitionAccepted.parse(
        await post(`/acquisitions/${encodeURIComponent(id)}/accept`),
      );
    },
    async declineAcquisition(id) {
      return Acquisition.parse(await post(`/acquisitions/${encodeURIComponent(id)}/decline`));
    },
    async pitches() {
      return PitchList.parse(await request("/pitches"));
    },
    async dismissPitch(id) {
      return Pitch.parse(await post(`/pitches/${encodeURIComponent(id)}/dismiss`));
    },
    async requestDraft(pitchId) {
      return Draft.parse(await post(`/pitches/${encodeURIComponent(pitchId)}/draft`));
    },
    async drafts() {
      return DraftList.parse(await request("/drafts"));
    },
    async draft(id) {
      return Draft.parse(await request(`/drafts/${encodeURIComponent(id)}`));
    },
    async createDraft(draft) {
      return Draft.parse(await post("/drafts", draft));
    },
    async updateDraft(id, update) {
      return Draft.parse(
        await request(`/drafts/${encodeURIComponent(id)}`, {
          method: "PATCH",
          body: JSON.stringify(update),
        }),
      );
    },
    async deleteDraft(id) {
      await request(`/drafts/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async publishDraft(id, url) {
      const path = `/drafts/${encodeURIComponent(id)}/publish`;
      return Draft.parse(
        url === null ? await request(path, { method: "DELETE" }) : await post(path, { url }),
      );
    },
    async aiSettings() {
      return AiSettings.parse(await request("/admin/ai"));
    },
    async setAiSetting(workload, setting) {
      return AiSettings.parse(
        await request(`/admin/ai/${workload}`, { method: "PUT", body: JSON.stringify(setting) }),
      );
    },
    async resetAiSetting(workload) {
      return AiSettings.parse(await request(`/admin/ai/${workload}`, { method: "DELETE" }));
    },
    async restartReembed() {
      return AiSettings.parse(await post("/admin/ai/reembed"));
    },
    async tryWebSearch(query) {
      return WebSearchTrial.parse(await post("/admin/ai/websearch/try", { query }));
    },
    async invites() {
      return InviteList.parse(await request("/admin/invites"));
    },
    async createInvite(body) {
      return CreatedInvite.parse(await post("/admin/invites", body));
    },
    async revokeInvite(id) {
      return Invite.parse(
        await request(`/admin/invites/${encodeURIComponent(id)}`, { method: "DELETE" }),
      );
    },
    async membership() {
      return Membership.parse(await request("/membership"));
    },
    async updateMembership(update) {
      return Membership.parse(
        await request("/membership", { method: "PATCH", body: JSON.stringify(update) }),
      );
    },
    async interests() {
      return InterestProfile.parse(await request("/interests"));
    },
    async correctInterest(kind, key, correction) {
      return Interest.parse(
        await request("/interests", {
          method: "PUT",
          body: JSON.stringify({ kind, key, correction }),
        }),
      );
    },
    async ask(question) {
      return LibrarianAnswer.parse(await post("/librarian/ask", { question }));
    },
    async register(token, name) {
      const { challengeId, options } = await post<{
        challengeId: string;
        options: PublicKeyCredentialCreationOptionsJSON;
      }>("/auth/register/options", { token, name });
      const response: RegistrationResponseJSON = await webauthn.startRegistration({
        optionsJSON: options,
      });
      return Me.parse(await post("/auth/register/verify", { challengeId, response, name }));
    },
    async signIn() {
      const { challengeId, options } = await post<{
        challengeId: string;
        options: PublicKeyCredentialRequestOptionsJSON;
      }>("/auth/sign-in/options");
      const response: AuthenticationResponseJSON = await webauthn.startAuthentication({
        optionsJSON: options,
      });
      return Me.parse(await post("/auth/sign-in/verify", { challengeId, response }));
    },
    async signOut() {
      await post("/auth/sign-out");
    },
  };
}
