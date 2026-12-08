# Data model

Last updated: 08/12/2026

This describes entities and relationships, not final column lists. Milestones define the exact schema in `packages/schema`. Every entity belongs to one user, carries created and updated timestamps, and is soft-deleted.

## Core

| Entity | Purpose | Key fields and relations |
|---|---|---|
| User | An account | identity, invite used |
| Item | Anything saved | type, URL, title, author, source site, language, queued, progress, kept or dismissed, triage score, "not for publication" flag, "do not process" flag (no content sent to model providers) |
| Snapshot | Original content at save time | belongs to Item; pointer to R2 object; capture method (client or server); content hash |
| Content | Canonical extracted form | belongs to Item; structured blocks; extractor name and version; quality score |
| Rendition | A derived form of an item | belongs to Item; kind (summary, key points, why-it-matters, transcript, later audio and others); generator and version; status; pointer to data |
| Highlight | A marked passage | belongs to Item; quoted text; prefix and suffix context; position in Content; timestamp range or page coordinates where relevant |
| Note | Owner's writing | attaches to a Highlight, an Item or a Concept page |

Renditions are the extension point for future forms. Adding a kind requires no schema change.

## Organisation

| Entity | Purpose | Key fields and relations |
|---|---|---|
| Collection | Manual grouping | name; "not for publication" flag; many-to-many with Item |
| Topic | Automatic grouping | name, description; many-to-many with Item; maintained by the system |
| Tag | Automatic keyword | many-to-many with Item |

## Knowledge

| Entity | Purpose | Key fields and relations |
|---|---|---|
| Relation type | Entry in the relationship catalogue | name, definition, who added it (seed or Librarian), status |
| Link | A typed relationship | source and target (each a Highlight, Item or Concept page); Relation type; one-sentence explanation; evidence quotes; confidence; how it was decided (decision model or generative) |
| Concept page | A generated page about one idea | title; generated body; version history; owner Notes kept separately |

## Periodicals

| Entity | Purpose | Key fields and relations |
|---|---|---|
| Source | A subscription | connector kind, address, settings, cursor, last checked |
| Entry | One incoming piece | belongs to Source; title, URL, published date, content; expiry date; state (unread, read by Librarian, promoted, saved, expired) |

An Entry becomes an Item only when the owner saves it or accepts it from Acquisitions.

## Agent roles

| Entity | Purpose | Key fields and relations |
|---|---|---|
| Activity | Log of every agent action and every action an external assistant takes over MCP | role (Librarian, Publicist or assistant), origin (MCP client), action, target, reason, undo data, undone flag |
| Bulletin entry | Something the Librarian reports | kind (insight, connection, change summary, question, answer); body; references; owner reply |
| Acquisition | A suggested piece of content | URL or Entry; reason; origin (Periodicals, reference followed, web search); state (pending, accepted, declined) |
| Pitch | A Publicist suggestion | angle, why now, format, topic, claims with the Highlights, Notes or Items each cites, supporting Highlights and Notes, grounding check result, state |
| Draft | Writing on the Writing desk | belongs to a Pitch or stands alone; format; topic; body with citation marks; published flag and link |
| Membership | Owner preferences | structured settings; Notes to the Librarian; Publicist settings |
| Interest profile | What the system has learned | weighted Topics, authors and sites; owner corrections |

## Operations

| Entity | Purpose | Key fields and relations |
|---|---|---|
| Event | Behaviour signal | kind (saved, opened, progress, highlighted, dismissed, accepted, declined); target; time |
| Change | Sync change log | per-user cursor, entity, field-level change |
| Job | Pipeline stage state | item, stage, status, attempts, error |
| Usage | Model spend ledger | user, workload alias, tokens or units, cost, time |
| AI setting | The model behind a workload alias, set on the admin page; applies to every account | workload alias, model and request options, price, changed by, time |
| Re-embed | Progress of re-embedding one account after the embedding model changed | user, model, kind and cursor reached, done, total, started, finished |

## Rules

- **Scoping:** every read and write is scoped to the user. AI settings are the exception: they belong to the deployment and only admins change them (decision 179).
- **Change log:** every mutation of a synced entity writes a Change in the same transaction.
- **Events:** record them from the first milestone that produces them. Resurfacing, triage and the interest profile depend on this history.
- **Deletion:** soft by default. Permanent deletion is an explicit owner action and removes the R2 objects too.
- **Highlights survive re-extraction:** when Content is regenerated, re-anchor each Highlight by its quoted text and context.
