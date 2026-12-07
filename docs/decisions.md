# Decisions

Last updated: 07/12/2026

Every settled design choice, with its reason. Add new entries at the end with the next number, the date, the decision, the reason and the alternative considered. Change an existing decision only with the owner's agreement, and record the change as a new entry that names the one it replaces.

## Product and scope

| # | Decision | Reason |
|---|---|---|
| 1 | Built for the owner first; multi-tenant and invite-only; no revenue target, billing or open sign-up | Removes onboarding, billing and abuse handling from version one while keeping the door open |
| 2 | Solo build, implemented by coding agents | Makes milestone order and automated tests the main risk controls |
| 3 | Success test: the owner uses nothing else for 30 days | Concrete, and forces capture and reading to be good before anything else |
| 4 | Full intelligence scope in version one; milestone order sequences the work without cutting it | Owner's choice to be ambitious |
| 5 | No importers and no export in version one | Owner's choice. Infrastructure backups of D1 and R2 still run |
| 6 | No sharing, public pages or collaboration in version one | Avoids permissions, moderation and copyright exposure for stored copies |
| 7 | English interface; any-language content; summaries in the source language; cross-language search | Translation loses nuance; multilingual embeddings make cross-language search cheap |
| 8 | Deferred: text-to-speech and new renditions, related-while-browsing, Android, Firefox, Safari extension, voice learning for the Publicist | Owner's choice. Groundwork only |

## Capture

| # | Decision | Reason |
|---|---|---|
| 9 | X and YouTube capture through share sheets and the Chrome extension, not their APIs | X API reads are metered per post; YouTube's API does not expose Watch Later |
| 10 | No Safari web extension | Owner's choice. On Apple platforms saving goes through the share sheet and highlighting happens in the app |
| 11 | Clients send the rendered page where possible; server fetch is the fallback | Captures paywalled and script-heavy pages as the owner saw them |
| 12 | Every item gets a permanent snapshot, and the raw snapshot is kept beside derived content | Link rot protection, and lets extraction be re-run as it improves |
| 13 | One-tap save with no required input; optional Collection chips and note afterwards; offline saves queue | Any required step at capture reduces how much is saved |
| 14 | A tweet save captures the author's whole thread, quoted tweets and media as one item; a linked article becomes its own linked item | The thread is the unit of meaning |
| 15 | Every video and audio item is transcribed; highlights are made on the transcript with timestamps | Makes media searchable and highlightable |
| 16 | The Gemini visual pass runs automatically for queued videos and on demand otherwise | The visual pass is the costly part |
| 17 | PDFs display as original pages with highlights overlaid; EPUBs reflow | Reflowing PDFs breaks papers with figures, tables and formulas |

## Library model

| # | Decision | Reason |
|---|---|---|
| 18 | One item type with independent properties: type, queued, progress, kept or dismissed | Makes "read later" and "bookmark" two properties of one thing |
| 19 | Manual groupings are Collections (many-to-many); automatic groupings are Topics | Keeps automation from rearranging deliberate choices |
| 20 | The snapshot is the canonical text for highlights; each highlight stores quote plus context and is re-found on the live page by fuzzy match | Highlights survive page edits and dead links |
| 21 | Highlights in code blocks preserve line breaks and indentation | A known weakness in existing tools, and central to technical reading |
| 22 | One highlight style with an optional note; no colours or manual tags | Colour systems are manual organisation |
| 23 | Notes attach to a highlight, item or concept page; no standalone notes | Keeps the product from becoming a notes app |
| 24 | One search box, hybrid keyword and meaning-based; asking the Librarian is a separate action | Search must be instant; an agent answer takes seconds and costs money |
| 25 | Library analogy for agent surfaces (Librarian, Bulletin, Acquisitions, Stacks, Periodicals, Membership); plain words for core actions | Gives the assistant character without making basic actions cryptic |

## Intelligence

| # | Decision | Reason |
|---|---|---|
| 26 | Typed links use an evolving catalogue seeded with supports, contradicts, extends, example of, implements; each link has a one-sentence explanation and evidence quotes; the Librarian may add types | Open-ended expression with enough structure to filter and to use decision models |
| 27 | Concept pages are generated and regenerated; owner notes live in a separate section that is never rewritten | Pages stay current; the owner's writing is safe |
| 28 | Renditions framework from the start; version one kinds are summary, key points, transcript and "why this matters to you" | Groundwork for audio, diagrams and video explainers without a schema change |
| 29 | All model calls go through Cloudflare AI Gateway using workload aliases | Per-workload model choice without redeploying; one place for metering and limits |
| 30 | Decision models first for bounded choices, escalating to generative models on low confidence | Decision APIs cost a fraction of generative calls and report usable confidence |
| 31 | The model behind each alias is chosen on the owner's own evaluation sets (for decisions: Gemini Decision 1 against Jev) | Published benchmarks disagree |
| 32 | Monthly budget cap, starting at 50 euros; reduced activity at 80%, essentials only at 100%; review after the first month | An always-on autonomous agent needs a hard ceiling |
| 33 | Third-party model providers may process all content, with a per-item "do not process" flag | Owner's choice |

## Agent roles

| # | Decision | Reason |
|---|---|---|
| 34 | A proactive Librarian replaces an in-app chat box; asking it questions covers chat | Owner's choice |
| 35 | Full autonomy for the Librarian, on three conditions: every action logged with a reason, every action undoable, permanent deletion only by the owner | Autonomy with every mistake recoverable |
| 36 | One Librarian per user in a Durable Object, triggered by events and schedules, using the same tool API as MCP | One tool surface to secure and test |
| 37 | Runtime is Pi Durable on Cloudflare's PiHarness, pinned, behind an internal interface | First-class on the chosen platform; pre-release status accepted by the owner; replaceable |
| 38 | The ingestion pipeline is deterministic and independent of the agent runtime | Saving must never depend on an agent being healthy |
| 39 | The Librarian reports in a Bulletin; at most one push a day, off by default; the owner replies there to steer | Proactive assistants fail when they interrupt |
| 40 | Suggested content goes to Acquisitions and enters the library only when accepted | Prevents a second unread pile |
| 41 | The queue is re-ranked daily; items untouched for 90 days move to the Stacks; nothing is dismissed for age | Keeps the queue honest without losing anything |
| 42 | Membership page: structured settings, free-text Notes to the Librarian, and a correctable view of the learned interest profile | Reliable settings, flexible instruction, inspectable agent |
| 43 | The Librarian may follow references cited in highlighted passages and propose them | The strongest relevance signal available |
| 44 | External assistants over MCP can read and add but cannot archive, dismiss or delete | An outside session can add clutter but never lose data |
| 45 | The Publicist is a second role on the same runtime; the Librarian checks its claims before a pitch is shown | Proven pattern of named roles on one system, with cross-checking |
| 46 | The Publicist pitches by default and drafts only on request | The goal is for the owner to write |
| 47 | The Publicist never posts; drafts leave by copy or share sheet | A public post cannot be undone |
| 48 | Formats: X post or thread, LinkedIn post, long-form article | The three the owner named |
| 49 | Every claim in a pitch or draft links to a highlight or source | Publishing under the owner's name is where an invented fact costs most |
| 50 | Collections and items can be marked "not for publication" | Keeps employer-related and private reading out of public drafts |
| 51 | Pitch volume scales with reading and highlighting activity; none in quiet periods | Owner's choice |
| 52 | Drafts can be marked published with a link; no engagement tracking | Avoids repetition without platform APIs or writing for metrics |

## Periodicals

| # | Decision | Reason |
|---|---|---|
| 53 | Subscriptions live in Periodicals; entries are not items; the Librarian reads them and promotes picks; unread entries expire after 30 days | Subscriptions without a second unread pile |
| 54 | Version one supports RSS, Atom and JSON Feed only | Owner's choice |
| 55 | Sources are built on a connector framework (check, map, cursor) | GitHub stars, tweets and newsletters can be added later without changing Periodicals or the Librarian |

## Architecture

| # | Decision | Reason |
|---|---|---|
| 56 | Cloudflare for everything: Workers, D1, Vectorize, R2, Queues, Durable Objects, AI Gateway | One platform, one bill, one deploy tool |
| 57 | D1 is the database; Postgres via PlanetScale and Hyperdrive is the escape route | Simplest option at this scale |
| 58 | Twelve-factor: stateless services, configuration from the environment, responsibilities decoupled by queues | Owner's requirement |
| 59 | One workspace monorepo; the API contract is defined once and generates TypeScript and Swift clients | Agents see everything; clients cannot drift from the backend |
| 60 | Extraction: site-specific extractors, then Defuddle, then Readability, then model repair | No single library parses everything; Defuddle handles code and runs in browser and server |
| 61 | The extraction regression corpus is saved in the repository; the internet is used only when adding pages | Repeatable tests |
| 62 | Local-first for metadata on native clients: SQLite, mutation queue up, cursor pull down, last write per field; bodies on demand | Instant feel without a third-party sync engine or syncing gigabytes |
| 63 | The change log is written from milestone 2 even though only later clients sync | Makes sync additive |
| 64 | Native SwiftUI apps; the article body renders in a web view with the shared reader; everything around it is native | One reader to maintain; must be indistinguishable from native or it is replaced |
| 65 | Invite-only accounts with passkeys and Sign in with Apple; the same service is the OAuth server for MCP | One identity system for every client |
| 66 | ~~Staging deploys on merge; production deploys on the owner's approval~~ (superseded by 69); agents hold no Cloudflare credentials | The owner's real library lives in production |
| 67 | Addresses: `library.davidmat.com`, `api.library.davidmat.com`, `staging.` prefix; Apple bundle `com.davidmat.library` | Owner's domain |
| 68 | The web app, extension, pipeline, agent roles and MCP server are built with Claude Code in the cloud; the Apple apps are built with Claude Code on the owner's Mac | The cloud environment cannot compile or run Apple apps |
| 69 | Merging to `main` deploys to staging, runs a smoke test against it, then deploys to production automatically if the smoke test passes. The owner's merge is the approval. `main` is protected: changes arrive only by pull request with passing CI, and only the owner merges. The `production` environment accepts deploys from `main` only | GitHub environment required reviewers need GitHub Enterprise in private repositories (Free, Pro and Team: public only). Alternative considered: a manually triggered production workflow; the owner chose deploy on merge (2026-12-07) |

## Milestone 1: foundation

| # | Date | Decision | Reason | Alternative considered |
|---|---|---|---|---|
| 70 | 07/12/2026 | pnpm workspaces with Turborepo for the monorepo | Strict installs catch undeclared dependencies; Turborepo's `--affected` runs only changed packages and their dependents in CI | npm workspaces with custom change detection; Nx (more features than a solo repo needs) |
| 71 | 07/12/2026 | Biome for lint and format; `tsc` for type-checking | One fast tool with one config replaces ESLint and Prettier | ESLint with typescript-eslint and Prettier |
| 72 | 07/12/2026 | TypeScript 5.9, not 7 | TypeScript 7 (the native compiler) is new; Wrangler's generated types, Vite and Vitest are built and tested against 5.x. Revisit when the toolchain supports 7 | TypeScript 7.0 |
| 73 | 07/12/2026 | Hono for the API Worker | Small, built for Workers, typed bindings, and `@hono/zod-openapi` can serve the contract that generates the TypeScript and Swift clients (decision 59) | Plain `fetch` handler; itty-router |
| 74 | 07/12/2026 | Zod 4 in `packages/schema` for validation and the API contract | One definition gives runtime validation, TypeScript types and, from milestone 2, the OpenAPI document | TypeSpec; hand-written OpenAPI |
| 75 | 07/12/2026 | Web app: Vite, React and TanStack Router, built as a static single-page app and served as Workers static assets through the Cloudflare Vite plugin. The API URL and commit are injected at build time by the deploy pipeline | No server rendering is needed for a signed-in personal app; type-safe routes; React is the most practical base for sharing `packages/reader` with the extension | React Router framework mode; Next.js on OpenNext; SvelteKit |
| 76 | 07/12/2026 | Vitest 5 with `@cloudflare/vitest-plugin` for Worker tests; Testing Library with jsdom for web components | API tests run offline inside the real Workers runtime with local D1, R2 and Queues. The older `@cloudflare/vitest-pool-workers` is deprecated in favour of this package | Jest; Miniflare driven by hand |
| 77 | 07/12/2026 | Wrangler for configuration, D1 migrations (`apps/api/migrations`, plain SQL) and deploys | The platform's own tool; numbered SQL migrations are tracked in `d1_migrations` per database | Drizzle Kit migrations (can be revisited in milestone 2 with the first tables) |
| 78 | 07/12/2026 | GitHub Actions: `ci.yml` runs Biome on the whole repository and type-check, test and build with `turbo --affected` on pull requests; `deploy.yml` deploys staging on merge to `main`, checks that staging's `/health` reports the merged commit, then deploys production. The owner's merge is the approval (decision 69) | Keeps Cloudflare credentials in Actions secrets only (decision 66) | Cloudflare Workers Builds (credentials and approval live outside GitHub) |
| 79 | 07/12/2026 | Cloudflare resources are created by an idempotent step in the deploy job (`scripts/provision.ts`) that calls the Cloudflare API, reading names from `apps/api/wrangler.jsonc`. The D1 database ID is written into the config in the CI workspace and never committed. Resources are named `library-<environment>-<purpose>` | Owner's choice. No manual setup, reproducible environments, no credentials outside Actions | Created by the owner by hand with IDs committed; Wrangler's automatic provisioning (open beta, and does not cover Queues or Vectorize) |
| 80 | 07/12/2026 | The Vectorize index is created now with 1024 dimensions and cosine distance. Milestone 5 may recreate it when the embedding model is chosen | Owner's choice. 1024 fits common multilingual embedding models, and the index stays empty until milestone 5, so recreating it costs nothing | Waiting until milestone 5 (would leave the milestone 1 binding criterion unmet); 768 dimensions |
| 81 | 07/12/2026 | Staging addresses are `library.stage.davidmat.com` (web) and `api.library.stage.davidmat.com` (API). Replaces the staging part of decision 67 | Owner's choice. Keeping staging outside `library.davidmat.com` means production cookies and passkeys (whose relying party covers subdomains) can never be sent to or accepted by staging | `staging.library.davidmat.com` and `staging.api.library.davidmat.com` (decision 67) |
| 82 | 07/12/2026 | Every directory in the architecture layout exists from milestone 1; unbuilt packages are stubs with a `package.json` and README; `apps/apple` holds only a README | Owner's choice. The layout criterion is met once and later milestones fill packages in | Creating each package in the milestone that builds it |
| 83 | 07/12/2026 | `jsonc-parser` edits Wrangler configuration in the provisioning script | Preserves comments and formatting; the config contains URLs, so stripping `//` comments by pattern is unsafe | A regular-expression comment stripper |
| 84 | 07/12/2026 | Repository tooling (`scripts/`) is a workspace package and is type-checked and tested like the rest; scripts run with Node's built-in TypeScript type stripping | CI scripts get the same checks as product code, with no build step | Plain JavaScript scripts without tests |
| 85 | 07/12/2026 | Playwright (Chromium) drives the post-deploy check: it loads the deployed web app and waits until it renders the API's commit | Proves the bundle loads and the browser can reach the API, CORS included; a request from Node cannot. Milestones 3 and 4 need Playwright for reader and extension tests anyway | A fetch-only check of the API and the page's meta tag (kept as the first, faster step) |

## Milestone 2: sign-in and saving

| # | Date | Decision | Reason | Alternative considered |
|---|---|---|---|---|
| 86 | 07/12/2026 | Accounts are created from a one-time invite made by the manual GitHub Actions workflow "Create invite" (`.github/workflows/create-invite.yml`, `scripts/create-invite.ts`). It takes staging or production, stores only the token's SHA-256 in D1, and writes the link to the job summary. Invites expire after 7 days by default and work once | Owner's choice. Cloudflare credentials stay in Actions, and no admin screen or bootstrap secret is needed for a single-owner app | An invite form for the signed-in owner; a bootstrap secret in Worker configuration |
| 87 | 07/12/2026 | Passkeys with `@simplewebauthn/server` 14 (API) and `@simplewebauthn/browser` 14 (web app). Discoverable credentials, no attestation. The relying party ID is the web app's host, taken from `WEB_ORIGIN`, so each environment has its own passkeys | Maintained, typed, runs in Workers; WebAuthn verification (CBOR, COSE, signatures) is easy to get subtly wrong by hand | Hand-written WebAuthn verification; Better Auth |
| 88 | 07/12/2026 | Sessions are opaque 256-bit tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie on the API host, valid 30 days; only their SHA-256 is stored. CORS allows only `WEB_ORIGIN` with credentials, and state-changing requests carrying another `Origin` are refused | The web app and API share a registrable domain, so a same-site cookie works without tokens in JavaScript; a stored hash means a database leak does not leak sessions; sessions can be revoked | Signed JWTs in local storage |
| 89 | 07/12/2026 | Extraction uses Defuddle 0.19.13 (its core class, given a parsed document), `@mozilla/readability` 0.6.0 and `linkedom` 0.18 as the DOM on the server | Defuddle and Readability need a DOM; linkedom is small and runs in Workers and Node | jsdom and happy-dom, which do not run in the Workers runtime |
| 90 | 07/12/2026 | `mdast-util-from-markdown` with the GFM and math extensions parses Markdown (corpus `expected.md` and model-repair output) into content blocks | The reference CommonMark parser; tables, code fences and math come from maintained extensions | marked; a hand-written parser |
| 91 | 07/12/2026 | Before a generic extractor runs, the page is normalised: code blocks become plain `<pre><code>` with an explicit language (including CodeMirror editors), every tab panel is shown and tab buttons removed, and note callouts become ordinary divisions. After Defuddle, each code block's text and language are restored from the page when the code matches ignoring whitespace | The corpus showed Defuddle dropping hidden tab panels and callouts, re-guessing languages wrongly (Go as Markdown) and trimming indentation; code fidelity must be exact | Site-specific extractors for each documentation site |
| 92 | 07/12/2026 | A stage's result is thin when it has fewer than 40 words or less than 15% of the page's visible words. If every stage is thin the best result is kept, so the item stays usable | Simple and deterministic; it moved the right corpus pages to the next stage. Revisit with the `decide` workload in milestone 5 | A model-scored quality check on every save |
| 93 | 07/12/2026 | Corpus scoring: the structure target is 0.95 (the corpus document gave none); targets apply to corpus-wide averages; images are not scored; text matches exactly, by containment or by trigram similarity of 0.9 or more after normalising quotes, dashes and case. Pages passing on every measure are listed in `corpus/baseline.json`, and CI fails if one of them stops passing | Makes the rules in `docs/test-corpus.md` executable; small typographic differences are not extraction errors | Exact string comparison; per-page targets |
| 94 | 07/12/2026 | Corpus pages are captured in the owner's Chrome: the rendered DOM is serialised after load with open shadow roots as declarative templates. Pages captured while signed in are scrubbed of account data before commit, and a test checks for known patterns | Owner's choice. The cloud environment cannot reach most sites, and a client capture is what the extension will send | A cloud environment with full network access |
| 95 | 07/12/2026 | Page content sent with a save is written to R2 at `incoming/<user>/<item>.html` on the request. The snapshot stage stores it at `snapshots/<user>/<item>/<sha256>.html` with its hash and deletes the incoming copy | Queue messages are limited to 128 KB, and the request must only do what is needed to answer | Sending the HTML in the queue message; storing the final snapshot on the request path |
| 96 | 07/12/2026 | When the client sent no content, the snapshot stage fetches the page and uses Browser Rendering's `content` quick action through the `BROWSER` binding when the response fails or has under 500 characters of visible text | Quick actions need no extra package or browser session handling | `@cloudflare/puppeteer` |
| 97 | 07/12/2026 | Model repair calls AI Gateway through the `AI` binding with the dynamic route `dynamic/repair` on the gateway named in the `AI_GATEWAY_ID` variable (`library`). The route must exist in the gateway; until it does, repair fails, the failure is recorded in the extraction trace and the best result is kept | Keeps model identifiers in gateway configuration (decision 29) with no API key in the Worker | AI Gateway's REST endpoint with a gateway token |
| 98 | 07/12/2026 | The change log has one auto-incrementing cursor for all users, read per user; each row holds the entity, its ID and the new value of every field the mutation set. Synced entities in milestone 2 are item, snapshot (metadata) and content (metadata; bodies download on demand). Accounts, sessions, jobs and events are server-side and not synced. Every write to a synced table is in a D1 batch with its change row | A monotonic per-user order with field-level values is what last-write-per-field sync needs (decision 62); D1 runs a batch as one transaction | A separate counter per user |
| 99 | 07/12/2026 | An item's processing state is its `status`: queued, extracting, ready or failed, with the error when failed. Per-stage attempts and errors are in `jobs` | One synced field is enough for every client to show progress | Deriving the state from jobs on every read |
| 100 | 07/12/2026 | API tests call the Worker in-process with a captured queue and drive the pipeline themselves; remote bindings are off in tests; WebAuthn is tested with a software authenticator that produces real ES256 registrations and signatures | Deterministic, offline tests that still exercise the real verification code | Letting the local queue consumer run on its own timer |
| 101 | 07/12/2026 | The API imports the extractor from `@library/extractor/server`, whose declarations have no DOM types | The Workers runtime types define their own `Element`, which conflicts with the DOM library the extractor is written against | Adding the DOM library to the API's type-check |
| 102 | 07/12/2026 | The post-deploy check retries for six minutes (36 attempts, 10 seconds apart) | The first production deploy failed only because TLS was unavailable for about two minutes while its certificate was issued | Two minutes (the milestone 1 setting) |
| 103 | 07/12/2026 | A pipeline stage runs for one queue delivery at a time: the delivery claims the stage's job row with a conditional update and a 16-minute lease; a delivery that finds it running is retried later, and one that finds it done stops. Content has the item's identifier | Queues deliver at least once; without a claim, duplicates could fetch a page the client already sent, extract twice and pay for repair twice | A Durable Object per item |

## Milestone 3: reader and highlights

| # | Date | Decision | Reason | Alternative considered |
|---|---|---|---|---|
| 104 | 07/12/2026 | `packages/reader` is plain DOM and TypeScript with no UI framework. It renders content blocks, maps selections to highlights and paints them; the web app wraps it in a React component | The Chrome extension draws on live pages and the native apps load it in a web view; neither should carry React or the web app | A React reader component shared through the web app |
| 105 | 07/12/2026 | Highlights and reading positions are offsets in a text model of the content: block texts joined by line breaks, table cells by tabs, math as its LaTeX source (rules in `packages/reader/src/text.ts`). The renderer marks each element holding content text with its start offset, so selections map to offsets without measuring layout. Rendered math and line breaks are atoms that a selection takes whole | One DOM-free definition the API, the reader and later the extension share; code keeps its exact whitespace because its text is used as-is | Storing DOM paths or XPath ranges (they break whenever rendering changes) |
| 106 | 07/12/2026 | A highlight stores its quote, 32 characters of context on each side and its position. Regenerated content re-anchors highlights in the same transaction: same position if quote and context are unchanged, else the best exact occurrence by context and nearness, else the best approximate match within 25% edits (short quotes also need their context). A highlight that cannot be found keeps its quote with no position and is listed, not deleted | The W3C Web Annotation quote-and-context approach, as used by Hypothesis; decision 20 requires highlights to survive re-extraction | Discarding highlights that do not match exactly |
| 107 | 07/12/2026 | `approx-string-match` 2 for approximate matching | Small, dependency-free implementation of Myers' bit-parallel algorithm, maintained by Hypothesis' author, runs in Workers | `diff-match-patch` (unmaintained, Bitap limited to 32-character patterns) |
| 108 | 07/12/2026 | `highlight.js` 11 with its common languages for syntax highlighting, on the language the extractor recorded; code with no or an unknown language is shown plain, with no guessing | Synchronous, no WebAssembly or async loading, output keeps the code's text exactly, which offsets rely on | Shiki (async grammar loading and a larger bundle); highlight.js auto-detection (guesses wrongly on short snippets) |
| 109 | 07/12/2026 | KaTeX 0.19 renders math blocks and inline math, with the reader's stylesheet importing KaTeX's | Fast, synchronous, works offline; MathML output is included for accessibility | MathJax (larger, asynchronous); showing LaTeX source |
| 110 | 07/12/2026 | Reading progress is saved as the text-model offset of the content at the top of the screen and the fraction scrolled, one second after scrolling stops and when the page is hidden. Progress becomes in progress when reading starts and done at 97%, and never moves back on its own; the owner can set it either way. Each progress change and each opening is a behaviour event | An offset restores the same passage on any screen width or device; fractions alone do not | Saving a scroll fraction only |
| 111 | 07/12/2026 | Notes are their own synced entity attached to a highlight (at most one) or an item; deleting a highlight deletes its note. Highlights and notes are synced entities in the change log. Migration 0003 writes change rows for the new item fields of existing items, so replay from cursor zero stays complete | Matches the data model (notes attach to highlights, items and later concept pages) while keeping "one highlight with an optional note" in the interface | A note column on highlights (would need a second store for item and concept page notes) |
| 112 | 07/12/2026 | Reader tests run in jsdom with layout stubbed where positions matter; behaviour in a real browser was checked with Playwright and Chromium for the pull request | Fast offline tests in the existing Vitest setup. Milestone 4 adds headless browser tests for the extension and can cover the reader in Chromium then | Vitest browser mode in CI now |
