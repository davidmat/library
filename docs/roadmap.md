# Roadmap

Last updated: 08/12/2026

## Current milestone

**Milestone 11.** Update this line in the pull request that completes a milestone.

## Rules

- Work on one milestone at a time, in roadmap order. Milestones 16 and 17 are the exception and run side by side.
- Milestones 1 to 14 are one branch and one pull request each. Milestones 15 to 21 are made of many pull requests, as each describes.
- A milestone is complete when every acceptance criterion below is demonstrated by an automated test or a recorded check in the pull request description, and CI is green. Where a criterion is the owner's word, it is recorded in `docs/decisions.md`.
- Scope is what the milestone lists. Anything else waits for its own milestone.
- The web app comes first (decisions 203, 235). Milestones 11 to 14 are the foundation: they build the concept agreed on 08/12/2026 (decisions 203 to 232). Then come design (15), a first acceptance round (16) alongside the AI optimisation round with WebMCP (17), polish and a second acceptance round (18), multi-user (19), hardening (20) and scaling (21). Everything on the roadmap is built in the cloud.
- Milestones 11 to 14 are built with the design system as it stands: a new screen is laid out from the existing components and patterns and gets no design canvas of its own, because every screen is redesigned in milestone 15 (decision 233).
- The iOS and macOS apps are in the backlog at the end of this file, without a number. They are looked at only after milestone 21.

## Milestone 1: Foundation

Scope: workspace monorepo, framework choices, CI, environments, deploy pipeline, an API that answers and a web app that loads.

Acceptance criteria:

- The repository layout matches `docs/architecture.md`.
- Each framework and tool choice has an entry in `docs/decisions.md`.
- One command installs, one runs everything locally, one runs all tests, one lints and type-checks. They are listed in the root `package.json`.
- CI runs lint, type-check and tests on every pull request and builds only what changed.
- Merging to `main` deploys API and web app to staging. A production deploy job runs after the staging deploy, only from `main`, and only if a smoke test against staging passes.
- `GET /health` on the staging API returns the deployed commit. The staging web app loads and shows it.
- D1, R2, Queues and Vectorize bindings exist per environment, with a migration mechanism and one empty migration applied.
- `corpus/` exists with the layout from `docs/test-corpus.md` and at least five pages.

## Milestone 2: Sign-in and saving

Scope: invite-only accounts with passkeys, the save endpoint, snapshot and extraction stages, item storage, the change log, behaviour events.

Acceptance criteria:

- An invited person can register a passkey and sign in on the web; an uninvited one cannot.
- Saving a URL returns in under 300 ms with an item identifier; snapshot and extraction complete asynchronously.
- Saving with client-supplied page content uses that content and performs no server fetch.
- The snapshot is stored in R2 and the canonical content in structured blocks, with extractor name and version.
- The extraction chain runs in the documented order, and each stage is covered by a test.
- The corpus suite runs in CI with the scoring from `docs/test-corpus.md`, on at least 40 pages.
- Every mutation writes a change-log row; a test proves a client can replay all changes from cursor zero.
- All data access is scoped by user; a test proves one user cannot read another's item.
- The web app lists saved items and shows processing state.

## Milestone 3: Reader and highlights

Scope: the reading view, the highlighter, notes, progress tracking.

Acceptance criteria:

- The reading view renders every block type, with syntax-highlighted, scrollable, copyable code.
- Reading progress is saved and restored.
- Selecting text creates a highlight; a note can be added, edited and removed.
- Highlights inside code blocks keep exact text, line breaks and indentation.
- After canonical content is regenerated, existing highlights re-anchor; a test covers changed surrounding text.
- An item page shows all of its highlights and notes together.
- `packages/reader` has no dependency on the web app, so the extension and the native web view can use it.

## Milestone 4: Chrome extension

Scope: one-click save with page capture, the post-save confirmation, live-page highlighting.

Acceptance criteria:

- One click saves the current page with its rendered content, including on a signed-in paywalled page (tested with a fixture that simulates one).
- The confirmation offers Collection chips and a note field and dismisses itself.
- Saving an X thread captures the whole thread, quoted posts and media as one item (tested with saved fixtures).
- Saving a YouTube page creates a video item.
- On a previously saved page, existing highlights appear on the live page.
- A highlight made on the live page appears in the reader, and the reverse.
- When the live page has changed, highlights that can no longer be found are listed, not lost.
- Extension tests run headlessly in CI.

## Milestone 5: Enrichment, search and links

Scope: gateway workloads, the decision cascade, renditions, tags and Topics, embeddings, hybrid search, typed links, concept pages, queue defaults and triage, the usage ledger and budget.

Acceptance criteria:

- Every model call names a workload alias; no model identifier appears in application code.
- Each workload has an evaluation set and a command that scores a candidate model against it.
- Each saved item receives summary, key points, "why this matters to you", tags, Topics, an embedding, a queue default and a triage score.
- Bounded choices call the decision alias first and escalate below the configured confidence; a test covers both paths.
- Search returns keyword and meaning-based matches across items, highlights, notes and concept pages, with type, Topic and Collection filters.
- A new highlight produces typed links with explanation and evidence quotes; each link can be dismissed.
- The relationship catalogue is data, seeded with the five starter types.
- Concept pages are generated and updated; owner notes on them are preserved across regeneration (tested).
- Usage is metered per user; calls are refused or reduced at the 80% and 100% thresholds (tested).
- Collections work end to end: create, add, remove, browse, "not for publication" flag.
- The corpus holds at least 150 pages.

## Milestone 6: Media and documents

Scope: video, audio, PDF and EPUB.

Acceptance criteria:

- Video and audio items get a transcript; highlights on the transcript store timestamps and seek the player.
- The visual pass runs automatically for queued videos and on request for others, and its output is searchable.
- A PDF upload displays original pages; highlights are drawn at the right position and survive reload.
- An EPUB upload reads in the normal reading view.
- All four types receive the same enrichment as articles.

## Milestone 7: Periodicals

Scope: the source connector framework, the feed connector, the Periodicals section.

Acceptance criteria:

- A connector interface with check, map and cursor operations; the feed connector implements it for RSS, Atom and JSON Feed.
- A second, trivial test connector proves a new source type needs no change outside `packages/sources` and its Membership section.
- Subscribing, unsubscribing and browsing work in the web app; entries are not items.
- Saving an entry creates an item through the normal pipeline.
- Entries expire after 30 days unless saved or promoted.
- Feed checks are scheduled, conditional and tolerant of malformed feeds (tested with saved fixtures).

## Milestone 8: The Librarian

Scope: the agent runtime, Librarian role, activity log and undo, Bulletin, Acquisitions, Stacks, Membership, interest profile.

Acceptance criteria:

- The agent runtime sits behind the `AgentRuntime` interface, with Pi Durable on PiHarness as the implementation and its versions pinned.
- One agent object per user; it resumes unfinished work after an interruption (tested).
- Every library-changing tool call writes an activity record; each kind of action has a tested undo.
- No agent tool can permanently delete.
- The daily queue review re-ranks the queue and moves items untouched for 90 days to the Stacks, reported in the Bulletin.
- The Librarian reads Periodicals entries and creates Acquisitions with a reason; accepting one saves it, declining one is remembered.
- It follows references from highlighted passages and can propose them.
- Bulletin entries appear in the web app; a reply from the owner reaches the Librarian and changes its behaviour in the next run (tested with a recorded run).
- The owner can ask the Librarian a question and get an answer that cites items and highlights.
- Membership settings, Notes to the Librarian and the learned interest profile are editable and are loaded on every run.
- Discovery and optional insights stop at 80% of budget; only essential enrichment continues at 100%.

## Milestone 9: The Publicist

Scope: Publicist role, pitches, drafts, the Writing desk.

Acceptance criteria:

- Pitches contain an angle, why now, a format and supporting highlights and notes.
- Pitch volume follows reading and highlighting activity; a period with none produces no pitches (tested).
- The Librarian's grounding check runs before a pitch is shown; a pitch with an unsupported claim is withheld (tested).
- Material marked "not for publication" never appears in a pitch or draft (tested).
- A starter draft is produced only on request, in the pitch's format, with each claim linked to its source.
- The owner can edit a draft, copy it out, mark it published and attach a link; published topics are not pitched again.
- Nothing in the system can post to an external platform.

## Milestone 10: MCP server

Scope: the remote MCP server and OAuth.

Acceptance criteria:

- An MCP client can authorise with OAuth against the identity service and is scoped to one user.
- Tools exist for search, read item, read highlights, save, tag, highlight, annotate and add to Collection.
- No tool archives, dismisses or deletes; a test enumerates the tool list to prove it.
- Actions taken through MCP are recorded in the activity log with their origin.
- The server passes a conformance check against the MCP specification current at build time.

## Milestone 11: Library, capture and the API client

Scope: shelves, the Library's views, Done and Archive, reading progress for every type, Up next, the Add dialog, drag and drop, aging into the Stacks, the OpenAPI document and the generated client (decisions 204 to 210, 219, 220).

Acceptance criteria:

- Every item is on exactly one shelf (Reading, Reference, Done, Stacks). A migration places existing items, and a test covers each case, including dismissed items moving to the Stacks.
- A newly saved repo or tool goes to Reference and everything else to Reading; the owner can move an item between the two.
- The Library has Reading, Reference, Stacks and All views as tabs, ordered newest save first. The Queue and Stacks pages are gone and their addresses redirect.
- Done and Archive are owner actions on Library rows and in the reader, and each can be undone. Reading an item to the end does not change its shelf (tested).
- Progress is recorded for articles, EPUBs, PDFs, video and audio, and shown as a bar on Library rows and in Up next.
- Up next shows the five highest-ranked Reading items with a reason each and is re-ranked after the Library changes. Ranking writes no Bulletin entry (tested).
- A Reading item the owner has not touched for 30 days, started or not, is moved to the Stacks by the Librarian, with an activity record and a tested undo. Only the owner's actions count as a touch (opening, reading further, a highlight, a note, adding to a Collection); a place in Up next does not. Reference items are never moved (tested).
- Opening a Stacks item the Librarian resurfaced returns it to Reading.
- The interest profile counts Done, Archive and aging.
- The Add dialog saves one or more pasted links and PDF or EPUB files, and replaces the sidebar's save field and the Library's upload control.
- Dragging a link, a list of links or a file over the Library or a Collection shows a drop overlay and saves on release; dropping on a Collection also adds the item to it (browser test).
- Delete is offered on Stacks rows and in an item's menu.
- The API serves an OpenAPI document generated from `packages/schema`, and `packages/api-client` is generated from it. The web app and the extension call the API only through that client. A test fails when the web app imports API internals or a route is missing from the contract.

## Milestone 12: The Encyclopedia

Scope: pages and their kinds, the compile and upkeep runs, evidence weights, comments, the Encyclopedia home, search, the MCP tools for pages and Periodicals, the scale test and the cost per article (decisions 213 to 216, 224 to 227, 230, 231). Chat and cards come in milestone 13: until then the Encyclopedia reports through plain Bulletin entries and the existing Acquisitions.

Acceptance criteria:

- Pages are one entity with a kind from a catalogue seeded with source, Topic, concept, technology, organisation, person and answer; the catalogue is data and the Librarian can add to it. Existing concept pages and Topics migrate with their versions and the owner's notes (tested).
- Every item gets a source page at save and counts as evidence from then on: highlights and notes first, then the key points of Done items, then Reference items, then unread items and anything in the Stacks (tested). A new highlight, note or Done updates the pages that draw on the item.
- A page holds only what the library holds: no sentence comes from the model's own knowledge or from the web (tested with a recorded run). Pages are written in English whatever the language of their sources, and quotes stay in the original language (tested).
- Deleting an item retires its source page, removes its citations and has the pages that cited it revised, reported in one Bulletin entry; Restore reverses it (tested). A source page offers the item's own actions.
- The compile run starts once activity has settled, and rewrites only the pages and sections the new material touches (tested).
- Every sentence of a generated page carries a citation that resolves to a highlight, note or item; a page with an uncited sentence is refused (tested).
- Pages link to pages with typed links; the relation catalogue is seeded with `part_of` and `made_by`; a page can have several parents.
- The Librarian creates, splits, merges and retires pages, each with an activity record and a tested undo. A page past the size limit is split.
- The upkeep run finds contradictions, stale claims, orphan pages and gaps, checks what changed plus a rotating slice of the rest, and turns a gap into a web search whose results arrive as Acquisitions. Its findings are Bulletin entries.
- The owner can comment on a passage, a page or a Topic, as a correction, a suggestion, a mark or a question. The Librarian answers with a new revision and a reply, the thread closes, and a reply reopens it. Comments re-anchor after a revision (tested).
- When the owner's comment explicitly tells it to, the Librarian archives an item, marks it Done or moves it to Deleted, logged as asked by the owner and undoable; without that instruction its reply only offers the action. No tool deletes permanently (tested with recorded runs).
- The owner cannot edit a generated page, and the owner's notes on a page are never passed to or written by the model (tested).
- The Encyclopedia home lists pages by kind and Topic, shows recent changes and searches. The Topics and Concepts pages are gone and their addresses redirect. Dropping a link or file on the Encyclopedia saves it.
- Search returns pages of every kind.
- MCP tools exist for reading a page, listing pages, reading the index, accepting an Acquisition, reading Periodicals sources and entries, subscribing to a feed, saving an entry and commenting on a page. A comment from an outside assistant never archives, marks done or deletes, and the test that enumerates the tools still proves that none archives, marks done, unsubscribes, dismisses or deletes.
- A test builds a synthetic library of 10,000 items and shows that the model calls and pages read for one new item stay within a fixed bound that does not grow with the library, and that search answers within the time the milestone sets.
- The storage limits of D1, Vectorize and R2 at 10,000 items are checked against current documentation and recorded in `docs/decisions.md`.
- The cost per article of building and keeping the Encyclopedia is measured on the test corpus and recorded in the pull request. At the monthly cap a new save is still summarised and searchable and page writing waits (tested).

## Milestone 13: Librarian Chat and Bulletin cards

Scope: the single conversation, acting on the owner's instruction, the card model, Acquisitions as cards, Discuss, suggestions, the MCP tools for the Librarian and the Bulletin (decisions 211, 212, 218, 221, 227 to 229).

Acceptance criteria:

- Chat is a single conversation per user: messages are stored, answers are streamed through the API and cite pages, items and highlights, and the conversation survives a reload and an interrupted agent run (tested with a recorded run).
- Chat keeps 7 days of scrollback and older messages are removed (tested). A standing instruction is saved to the Librarian's notes in Membership and still changes the next run after the message is gone (tested with a recorded run). An answer can be saved as an answer page.
- An answer may add what the Librarian knows or finds on the web, labelled as coming from outside the library; nothing of it reaches an Encyclopedia page (tested).
- When the owner tells it to in Chat, the Librarian archives items, marks them Done, changes Collections and moves items to Deleted, each logged as asked by the owner with a tested undo. The tools for this run only in a run started by the owner's own message: never in a background run and never for a message from an outside assistant (tested). No tool empties Deleted.
- The Bulletin is a board of cards with a kind, an origin, a state and actions. Existing Bulletin entries, including the Encyclopedia's, and pending Acquisitions are migrated to cards.
- Work the Librarian starts on its own posts only to the Bulletin (tested). A card the owner asks for in Chat appears in the chat and on the board as one record, and acting on it in one place shows in the other (tested).
- Every card has Discuss, which opens Chat with the card as its subject. Threaded replies are gone.
- A card leaves the board when the owner acts on it or dismisses it, and an untouched card fades after 7 days; both stay in the card history (tested).
- Acquisitions are cards; the Acquisitions page is gone and its address redirects. Accepting saves the item, and a decline is remembered. A faded Acquisition is not a decline (tested).
- A recommendation card is posted only when an item in the Library or the Stacks has become more relevant; ranking Up next posts none, and no run posts a daily reading list (tested).
- Accepting a source suggestion card subscribes in Periodicals. Accepting a Collection suggestion card adds its items to the Collection.
- Housekeeping and Encyclopedia changes are reported as one grouped changes card, at most one a day, with an undo for each action in it.
- A card is posted only above the notability threshold, and a burst of saves leads to one synthesis run (tested).
- MCP tools exist for asking the Librarian and reading Bulletin cards. An exchange with an outside assistant is shown in the owner's Chat under the assistant's name and is treated as a question only (tested).
- Chat is standard budget priority; discovery and insight cards are optional and stop at 80% of the budget.

## Milestone 14: Media captures

Scope: image, PDF-region and video-moment captures, and figures on pages (decision 217).

Acceptance criteria:

- The owner can capture an image in the reading view, a region of a PDF page, and a moment in a video (a frame at a timestamp with the transcript around it).
- A capture is stored in R2 with its source and position, gets a generated description, is found by search, can carry a note, and is a synced entity in the change log.
- The extension can capture an image on a live page.
- EPUB images are kept and shown in the reading view.
- Captures survive re-extraction of their item (tested).
- Encyclopedia pages embed captures as figures with their citation; a video moment opens the player at that time.
- An item marked "do not process" sends no capture to a model provider (tested).

## Milestone 15: Design

Starts when milestone 14 is merged. The design is agreed with the owner first, then built in one pull request per area.

Scope: an end-to-end redesign of the web app and the extension, screen by screen and flow by flow: interaction, user experience, information hierarchy and how it feels to use, not only how it looks (decision 233). The design system may change with it.

Acceptance criteria:

- A design review covers every screen and flow as built: the Library and its tabs, the reader, capture, Periodicals, the Encyclopedia and its comments, Collections, Chat, the Bulletin, the Writing desk, search, Membership, Activity, Deleted, Admin, sign-in and the extension. For each it names what is wrong in interaction, hierarchy and feel.
- The five walkthroughs of the concept document are designed as flows from start to end, not as separate screens.
- Every screen and flow has a design on a canvas page, for phone and desktop, in light and dark, with its empty, loading and error states. The owner agrees each design before it is built.
- A change to the design system is made in `docs/design-system.md` and `docs/design/riso-tokens.json` first, then in code.
- Every agreed design is built, and each pull request shows the screen before and after.
- Keyboard use, focus order and contrast are checked on every screen.
- Behaviour and the API contract stay as milestones 11 to 14 left them; a change the design calls for is put to the owner and recorded in `docs/decisions.md`.

## Milestone 16: Acceptance, first round

Starts when milestone 15 is complete and runs alongside milestone 17. Each note becomes its own small pull request.

Scope: the owner uses the web app on production with his own library and goes through it screen by screen; the tweaks and fixes that come out of it (decision 233).

Acceptance criteria:

- The owner has walked through every screen and the five walkthroughs on production. Each note is recorded and becomes a small pull request, merged when green, showing before and after.
- Every gap still open from earlier milestones is closed, or deferred by the owner with a decision.
- The round is complete when the owner says so, recorded in `docs/decisions.md`.

## Milestone 17: AI optimisation, with WebMCP

Starts when milestone 15 is complete and runs alongside milestone 16, in its own threads. Each idea is its own pull request.

Scope: WebMCP, and bringing the Librarian, the Encyclopedia and the outside-assistant surfaces to the current state of AI-native practice, from the ranked list in the gap analysis of 08/12/2026 (https://claude.ai/artifact/1rUj2G1d4ZPG9wFZYuAiwa; decisions 222, 234, 235).

WebMCP is always built. Its acceptance criteria:

- The WebMCP specification and Chrome's documentation current at build time are read, and the version built against is recorded in `docs/decisions.md`. Declarative form tools and the inspector are used where that version has them.
- One module in the web app registers the tools when the browser exposes the API and has no effect when it does not (both tested).
- Tools exist to search the library, save a link, read the open item and its highlights, highlight or add a note on the open item, comment on the open Encyclopedia page, ask the Librarian and read Bulletin cards.
- Every tool calls the generated API client; a test enumerates the tools to prove that none archives, marks done, unsubscribes, dismisses or deletes.
- Changes made through a tool are in the activity log with WebMCP as their origin.
- The origin-trial token is build configuration per environment; a recorded check shows the tools working in Chrome on staging.

The other ideas, in rank order. The owner picks which are built:

1. Trace and score every Librarian run: agent tracing on the API Worker, spans for Pi runs, and scorers for the Encyclopedia's citations, outside knowledge, contradictions, page churn and cost per article.
2. Library UI inside outside assistants through MCP Apps, built from the same components as Chat's cards.
3. A typed memory of the owner for the Librarian: facts, events, instructions and tasks, superseded when they change, which the owner can see and correct.
4. Code mode for compile and upkeep runs, if a spike shows it lowers the cost per article.
5. An Agent Skill that teaches outside assistants to use the Library connector.
6. The MCP features of the specification current at the time: tasks for long calls, follow-up questions within a call, trace context and client metadata documents.
7. Multimodal embeddings for captures, video moments and PDF regions.
8. Time-aware claims in the Encyclopedia: when a claim was true and when a later source superseded it.
9. Voice: talking to the Librarian, in the same conversation as Chat.
10. Active recall: Review cards that ask about what the owner has read.

Acceptance criteria for the picked ideas:

- At the start of the milestone the list is checked against what is current then: ideas that have moved on are updated, new ones are added, and the owner picks which are built. His choice is recorded in `docs/decisions.md`.
- Every picked idea is built in its own pull request with its acceptance criteria in the description, and each new dependency or service has a decision entry.
- Quality and cost are measured before and after on the recorded Encyclopedia runs and the test corpus, and no picked idea ships if it lowers the scores or raises the cost per article without the owner's agreement.
- The read-and-add rule for outside assistants, the activity log with undo, and the budget ceiling hold for everything built in the milestone (tested).
- The milestone is complete when WebMCP is merged and every picked idea is merged or deferred by the owner, recorded in `docs/decisions.md`.

## Milestone 18: Polish and acceptance, second round

Starts when milestones 16 and 17 are complete. Each note becomes its own small pull request.

Scope: what milestone 17 added or changed is brought to the design agreed in milestone 15, and the owner goes through the whole web app again (decision 235).

Acceptance criteria:

- Every screen and flow that milestone 17 added or changed has a design the owner agreed, and is built to it.
- The owner has walked through every screen and the five walkthroughs on production again. Each note becomes a small pull request, merged when green, showing before and after.
- The milestone is complete when the owner says the web app is accepted for one user, recorded in `docs/decisions.md`. Milestone 19 does not start before that.

## Milestone 19: Multi-user

Starts when the owner has accepted the web app in milestone 18. The acceptance criteria are written with the owner at its start (decision 235).

Scope: more than one person uses the app, each with a library of their own. Today a second account can be made by an invite from a GitHub workflow (decision 86), data is kept per user and the Librarian is one object per user, but nothing else was designed for other people.

The milestone starts with an analysis, agreed with the owner and recorded in `docs/decisions.md`, that answers at least:

- Who can invite and remove people, and where in the app.
- Which settings are per person and which stay with the admin, such as the models and the budget.
- How each person's spend is capped and how the admin sees it.
- Whether anything is shared between people, or every library stays private.
- How another person installs the extension, which today is loaded unpacked from a build (decision 123).
- Which tests prove that no path through the API, the MCP server or an agent run reaches another person's library.

## Milestone 20: Hardening

Starts when milestone 19 is complete. The acceptance criteria are written with the owner at its start (decision 235).

Scope, in outline: a security review of sign-in, the OAuth server, the MCP server, the extension and what saved content can make an agent do; backups with a tested restore; rate limits; error monitoring and alerts; recovery of queues and agent runs after a failure; the pre-release dependencies; export and deletion of an account.

## Milestone 21: Scaling

Starts when milestone 20 is complete. The acceptance criteria are written with the owner at its start (decision 235).

Scope, in outline: the load and the cost of many people with libraries of up to 10,000 items each, measured against the limits of the database, the vector index, the queues and the agent runtime, and the changes those measurements call for.

## Backlog

Not scheduled and not numbered. Nothing here is started before milestone 21 is complete (decision 235).

### iOS and macOS apps

The first step is an analysis of what starting them means, put to the owner. They are built on the owner's Mac. What follows is the scope as last written, kept for that analysis.

Sync and iOS.

Scope: the sync endpoints, the generated Swift client, the iOS app, the share extension, Sign in with Apple.

Acceptance criteria:

- Push and pull sync endpoints with cursor-based pull and last-write-per-field resolution, tested for conflicts and replays.
- The iOS app launches to a usable library from its local database with no network.
- Saving from the share sheet works offline and syncs later.
- The share extension sends rendered page content from Safari where the system provides it; otherwise the in-app browser captures it.
- The Library with its views and Up next, the reader, highlights and captures, search, Periodicals, the Encyclopedia with comments, Chat, the Bulletin, the Writing desk and Membership are all present. Done and Archive are swipes.
- The owner cannot tell where the article web view starts.

macOS.

Scope: the macOS target of the same SwiftUI codebase, its share extension, keyboard navigation and window behaviour.

Acceptance criteria:

- Feature parity with iOS.
- The share extension appears in the macOS share menu.
- Full keyboard navigation of lists and the reader.
