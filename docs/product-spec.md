# Product specification

Last updated: 07/12/2026

## Purpose

One place to capture anything worth coming back to, read it well, mark it up, and have the system organise it, connect it and turn it into knowledge without manual upkeep.

Version one is built for a single owner. The system is multi-tenant from the start and invite-only; there is no open sign-up, billing or onboarding.

Success test for version one: the owner uses nothing else for 30 days.

## Vocabulary

Use these names in code, API and UI. Plain words for core actions; the library analogy for everything the agent roles do.

| Term | Meaning |
|---|---|
| Item | Anything saved: article, video, audio, tweet thread, PDF, EPUB, repo or tool |
| Save | The one-tap act of adding an item |
| Queue | Items the owner intends to read, watch or listen to |
| Snapshot | The permanent copy of an item's original content, taken at save time |
| Highlight | A marked passage in an item, with an optional note |
| Collection | A manual grouping. Many-to-many, like a playlist |
| Topic | An automatic grouping maintained by the system |
| Link | A typed relationship between two things in the library |
| Concept page | A generated, continuously updated page about one idea |
| Rendition | A derived form of an item: summary, key points, transcript, and later audio or diagrams |
| Librarian | The agent role that maintains the library and finds new material |
| Publicist | The agent role that pitches things for the owner to write |
| Bulletin | Where the Librarian reports what it found and did |
| Acquisitions | Content the Librarian suggests; enters the library only when accepted |
| Stacks | Items kept and searchable but no longer queued |
| Periodicals | Feed subscriptions. Entries are not items until saved |
| Membership | The owner's preferences and notes to the agent roles |
| Writing desk | Where the Publicist's pitches and the owner's drafts live |

## The item model

Every saved thing is one item with independent properties:

- **Type:** article, video, audio, tweet, PDF, EPUB, repo, tool.
- **Queued:** yes or no. The system sets a default from type and content; the owner can change it.
- **Progress:** unread, in progress, done.
- **Kept or dismissed.**

A repo is kept and not queued. An article is kept, queued and unread, then kept and done; it stays in the library. There is no separate "bookmarks" area and no inbox-to-archive pipeline.

## Capture

- **Surfaces:** Chrome extension, iOS share sheet, macOS share sheet, and the web app.
- **Flow:** one tap, no questions. A brief confirmation offers optional Collection chips (with suggestions) and a note field, then disappears. Saves made offline queue and sync.
- **Page capture:** the client sends the rendered page where it can, so paywalled and script-heavy pages are captured as the owner saw them. The server fetches only as a fallback.
- **Snapshot:** every item gets a permanent snapshot.
- **Tweets:** the whole thread by the author, quoted tweets, images and video links are one item. An article linked from the tweet is saved as its own item and linked to it.
- **Video and audio:** every item gets a transcript.
- **Uploads:** PDF and EPUB files.

## Reading

- **Reading view:** clean typography, with code blocks preserved exactly, syntax highlighted, horizontally scrollable and copyable.
- **PDF:** original pages displayed with highlights drawn on top. Extracted text is used for search and enrichment.
- **EPUB:** reflowed through the reading view.
- **Video and audio:** player with the transcript alongside; highlights are made on the transcript and carry timestamps.
- **Language:** English interface. Content in any language; summaries are written in the source language; search works across languages.

## Highlights and notes

- One highlight style with an optional note. No colours and no manual tags.
- The snapshot is the canonical text. Each highlight stores the quoted text and its surrounding context.
- In Chrome, the extension lets the owner highlight on the live page and shows existing highlights there by re-finding the quoted text.
- Highlights inside code blocks keep line breaks and indentation.
- Notes attach to a highlight, an item or a concept page. There are no standalone notes.

## Organisation and search

- **Collections** are manual. The system may suggest; it adds on its own only where Membership allows.
- **Topics and tags** are automatic.
- **Search:** one box combining keyword and meaning-based matching across items, highlights, notes, transcripts and concept pages, with filters for type, Topic and Collection. Asking the Librarian a question is a separate action.

## Intelligence on every save

Each saved item receives (unless marked "do not process"): extraction, summary, key points, "why this matters to you", tags, Topics, an embedding, a default queue decision, and a triage score for the queue.

Each highlight is linked to related highlights, items and concept pages. Links are typed from an evolving catalogue that starts with: supports, contradicts, extends, example of, implements. Every link carries a one-sentence explanation and the quotes it rests on. The Librarian may add a relation type when a pattern recurs.

Concept pages are generated and regenerated as highlights arrive. The owner's notes on a concept page sit in their own section and are never rewritten.

## The Librarian

An always-on agent role, one per user.

- **Does:** maintains tags, Topics, links and concept pages; re-ranks the queue daily; moves items untouched for 90 days to the Stacks; reads Periodicals; follows references cited in highlighted passages; searches the web on the owner's Topics; proposes Acquisitions; answers questions about the library.
- **Autonomy:** full. It may reorganise, merge, archive and dismiss without asking. Three conditions always hold: every action is logged with its reason, every action can be undone with one tap, and nothing is permanently deleted except by the owner.
- **Bulletin:** insights, connections, suggestions and a summary of changes. The owner replies there to steer it. At most one push notification a day, off by default.
- **Acquisitions:** suggestions wait on a separate shelf with the reason for each. They enter the library only when the owner accepts.
- **Budget:** a monthly cap across all model usage, starting at 50 euros. At 80% the Librarian stops discovery and optional insights. At 100% only essential enrichment of new saves continues.

## Periodicals

- Subscriptions to RSS, Atom and JSON Feed sources.
- Entries live in Periodicals and are not items. The Librarian reads all of them and promotes its picks to Acquisitions. The owner can browse and save directly.
- Unread entries expire after 30 days.
- Sources are built on a connector framework so that other source types can be added later without changing Periodicals or the Librarian.

## The Publicist

A second agent role on the same runtime, with its own instructions and Membership section.

- **Pitches:** an angle, why now, and the highlights and notes that support it. Volume scales with how much the owner has read and highlighted, and is zero in quiet periods.
- **Drafts:** a starter draft is produced only on request. The owner edits in a simple drafting view on the Writing desk.
- **Formats:** X post or thread, LinkedIn post, long-form article (outline first).
- **Grounding:** every factual claim links to a highlight or source in the library. Drafts separate what a source says from what the owner thinks. The Librarian checks this before a pitch is shown.
- **Publishing:** the Publicist never posts. Drafts leave through copy or the share sheet.
- **Off-limits:** any Collection or item can be marked "not for publication" and is then never used.
- **After publishing:** the owner can mark a draft as published and paste its link, so the topic is not repeated.

## Membership

- Structured settings: interests, exclusions, how bold the Librarian may be, Bulletin frequency, budget, followed sources, Publicist preferences.
- A free-text "Notes to the Librarian" box.
- A view of the interest profile the system has learned, which the owner can correct.

## External assistants

A read-write MCP server lets assistants such as Claude and ChatGPT search, read, save, tag, highlight, annotate and add to Collections. They cannot archive, dismiss or delete.

## Out of scope for version one

Importers from other services, export, sharing and public pages, Safari and Firefox extensions, Android, X or YouTube API sync, GitHub stars, a newsletter email address, text-to-speech and other new renditions, related-items-while-browsing, learning the owner's writing voice, engagement tracking, billing and open sign-up.

Lay groundwork for these where the data model already allows (renditions, source connectors, behaviour events), and build none of them.
