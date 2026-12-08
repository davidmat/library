/**
 * Milestone 12: migration 0016 carries existing data into the Encyclopedia. An empty database is
 * migrated to 0015, filled with concept pages, their versions and passages, a note on a concept
 * page, Topics and items (one deleted), and then migrated to 0016.
 */
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

const db = () => env.MIGRATION_DB;
const T = 1_765_000_000_000;

beforeAll(async () => {
  const migrations = env.TEST_MIGRATIONS;
  const at = migrations.findIndex((m) => m.name.startsWith("0016_"));
  expect(at).toBeGreaterThan(0);
  await applyD1Migrations(db(), migrations.slice(0, at));
  const run = (sql: string, ...values: unknown[]) =>
    db()
      .prepare(sql)
      .bind(...values);
  await db().batch([
    run(
      "INSERT INTO invites (id, token_hash, created_at, expires_at) VALUES ('inv', 'hash', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO users (id, name, invite_id, created_at, updated_at) VALUES ('u1', 'Owner', 'inv', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO items (id, user_id, url, title, status, created_at, updated_at) VALUES ('i1', 'u1', 'https://a.example/rot', 'Link rot', 'ready', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO items (id, user_id, url, title, status, created_at, updated_at) VALUES ('i2', 'u1', 'https://a.example/untitled', '', 'ready', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO items (id, user_id, url, title, status, created_at, updated_at, deleted_at) VALUES ('i3', 'u1', 'https://a.example/gone', 'Gone', 'ready', ?, ?, ?)",
      T,
      T,
      T + 5,
    ),
    run(
      "INSERT INTO highlights (id, user_id, item_id, quote, prefix, suffix, created_at, updated_at) VALUES ('h1', 'u1', 'i1', 'Half of all links stop working', '', '', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO concept_pages (id, user_id, title, description, body, version, generated_at, created_at, updated_at) VALUES ('c1', 'u1', 'Link rot', 'Links decay', 'Links decay [1].', 2, ?, ?, ?)",
      T + 2,
      T,
      T + 2,
    ),
    run(
      "INSERT INTO concept_page_versions (id, user_id, concept_page_id, version, body, created_at) VALUES ('v1', 'u1', 'c1', 1, 'First draft [1].', ?)",
      T + 1,
    ),
    run(
      "INSERT INTO concept_page_highlights (id, user_id, concept_page_id, highlight_id, created_at) VALUES ('m1', 'u1', 'c1', 'h1', ?)",
      T + 1,
    ),
    run(
      "INSERT INTO notes (id, user_id, item_id, target_type, target_id, body, created_at, updated_at) VALUES ('n1', 'u1', NULL, 'concept_page', 'c1', 'My own view', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO search_index (title, body, user_id, kind, target_id, item_id) VALUES ('Link rot', 'Links decay', 'u1', 'concept_page', 'c1', '')",
    ),
    run(
      "INSERT INTO topics (id, user_id, name, created_at, updated_at) VALUES ('t1', 'u1', 'Web archiving', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO topics (id, user_id, name, created_at, updated_at) VALUES ('t2', 'u1', 'Empty topic', ?, ?)",
      T,
      T,
    ),
    run(
      "INSERT INTO item_topics (id, user_id, item_id, topic_id, created_at, updated_at) VALUES ('it1', 'u1', 'i1', 't1', ?, ?)",
      T,
      T,
    ),
  ]);
  await applyD1Migrations(db(), migrations.slice(at, at + 1));
});

describe("migration 0016", () => {
  it("turns concept pages into concept pages of the Encyclopedia, with the same ids", async () => {
    const page = await db()
      .prepare("SELECT kind, title, summary, body, revision, status FROM pages WHERE id = 'c1'")
      .first();
    expect(page).toEqual({
      kind: "concept",
      title: "Link rot",
      summary: "Links decay",
      body: "Links decay [1].",
      revision: 2,
      status: "active",
    });
    const revisions = await db()
      .prepare(
        "SELECT revision, body, cause FROM page_revisions WHERE page_id = 'c1' ORDER BY revision",
      )
      .all();
    expect(revisions.results).toEqual([
      { revision: 1, body: "First draft [1].", cause: "migration" },
      { revision: 2, body: "Links decay [1].", cause: "migration" },
    ]);
    const citations = await db()
      .prepare(
        "SELECT revision, target_type, target_id, item_id FROM page_citations WHERE page_id = 'c1'",
      )
      .all();
    expect(citations.results).toEqual([
      { revision: 2, target_type: "highlight", target_id: "h1", item_id: "i1" },
    ]);
  });

  it("keeps the owner's note on the page, and marks the page for a rewrite", async () => {
    const note = await db()
      .prepare("SELECT target_type, target_id FROM notes WHERE id = 'n1'")
      .first();
    expect(note).toEqual({ target_type: "concept_page", target_id: "c1" });
    const marks = await db()
      .prepare(
        "SELECT target_type, target_id FROM encyclopedia_pending WHERE user_id = 'u1' ORDER BY reason",
      )
      .all<{ target_type: string; target_id: string }>();
    const topicPage = await db()
      .prepare("SELECT id FROM pages WHERE topic_id = 't1'")
      .first<{ id: string }>();
    expect(marks.results).toEqual([
      { target_type: "page", target_id: topicPage?.id },
      { target_type: "page", target_id: "c1" },
    ]);
  });

  it("gives every Topic a Topic page, and every item a source page", async () => {
    const topics = await db()
      .prepare("SELECT topic_id, title, kind FROM pages WHERE kind = 'topic' ORDER BY title")
      .all();
    expect(topics.results).toEqual([
      { topic_id: "t2", title: "Empty topic", kind: "topic" },
      { topic_id: "t1", title: "Web archiving", kind: "topic" },
    ]);
    const sources = await db()
      .prepare(
        "SELECT item_id, title, status, revision FROM pages WHERE kind = 'source' ORDER BY item_id",
      )
      .all();
    expect(sources.results).toEqual([
      { item_id: "i1", title: "Link rot", status: "active", revision: 0 },
      { item_id: "i2", title: "https://a.example/untitled", status: "active", revision: 0 },
      { item_id: "i3", title: "Gone", status: "retired", revision: 0 },
    ]);
  });

  it("searches pages as pages, and seeds the catalogues", async () => {
    const search = await db()
      .prepare(
        "SELECT kind, target_id FROM search_index WHERE user_id = 'u1' AND kind IN ('page', 'concept_page') ORDER BY target_id",
      )
      .all<{ kind: string; target_id: string }>();
    expect(search.results.map((r) => r.kind)).not.toContain("concept_page");
    expect(search.results.map((r) => r.target_id)).toContain("c1");
    const kinds = await db()
      .prepare("SELECT COUNT(*) AS n FROM page_kinds WHERE user_id IS NULL")
      .first<{ n: number }>();
    expect(kinds?.n).toBe(7);
    const relations = await db()
      .prepare("SELECT key FROM relation_types WHERE key IN ('part_of', 'made_by') ORDER BY key")
      .all<{ key: string }>();
    expect(relations.results.map((r) => r.key)).toEqual(["made_by", "part_of"]);
  });
});
