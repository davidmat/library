# @library/sources

The source connector framework (decision 147) and the feed connector for RSS, Atom and JSON Feed (decision 148).

- `src/connector.ts`: the `Connector` interface (`check`, `map`, `cursor`, plus `prepare` and the declarative `fields` form).
- `src/index.ts`: the registry. Add a new connector to the map there; nothing outside this package names a connector (`test/boundary.test.ts` enforces it).
- `src/feed/`: the feed connector and its parser.
- `src/testing.ts`: `counterConnector`, registered only by tests to prove a new kind of source needs no change elsewhere.
- `test/feed-corpus.test.ts`: reads the real feeds in `feed-corpus/` at the repository root and compares them with their `expected.json` (`docs/feed-corpus.md`).
- `test/fixtures/`: saved feeds, including malformed ones. The API tests read them too. Biome does not touch them.
