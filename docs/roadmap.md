# Roadmap

Last updated: 08/12/2026

## Current milestone

**Milestone 11.** Update this line in the pull request that completes a milestone.

## Rules

- Work on one milestone at a time, on its own branch, in one pull request.
- A milestone is complete when every acceptance criterion below is demonstrated by an automated test or a recorded check in the pull request description, and CI is green.
- Scope is what the milestone lists. Anything else waits for its own milestone.
- Milestones 1 to 10 are built in the cloud. Milestones 11 and 12 are built on the owner's Mac.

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

## Milestone 11: Sync and iOS

Built on the owner's Mac.

Scope: the sync endpoints, the generated Swift client, the iOS app, the share extension, Sign in with Apple.

Acceptance criteria:

- Push and pull sync endpoints with cursor-based pull and last-write-per-field resolution, tested for conflicts and replays.
- The iOS app launches to a usable library from its local database with no network.
- Saving from the share sheet works offline and syncs later.
- The share extension sends rendered page content from Safari where the system provides it; otherwise the in-app browser captures it.
- The reader, highlights, search, Bulletin, Acquisitions, Periodicals, Writing desk and Membership are all present.
- The owner cannot tell where the article web view starts.

## Milestone 12: macOS

Built on the owner's Mac.

Scope: the macOS target of the same SwiftUI codebase, its share extension, keyboard navigation and window behaviour.

Acceptance criteria:

- Feature parity with iOS.
- The share extension appears in the macOS share menu.
- Full keyboard navigation of lists and the reader.
