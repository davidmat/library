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
