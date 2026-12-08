/**
 * The connect stage (docs/architecture.md, "Capture and ingestion flow", step 5) for a new
 * highlight: embed it, find related highlights, items and concept pages by embedding, decide typed
 * links through the cascade, and file the highlight under the concept pages it bears on,
 * regenerating them. Linking and concept pages are optional work: when the budget refuses them,
 * the highlight is still embedded for search.
 */
import {
  BudgetRefused,
  type ConceptPassage,
  type LinkCandidate,
  type Models,
  matchConcepts,
  proposeConcept,
  proposeLinks,
  type RelationType,
  writeConceptPage,
} from "@library/ai";
import { changeRow } from "./changes";
import type { Library } from "./library";
import { indexStatements } from "./search";
import { newId, now } from "./util";
import { deleteVectors, queryVectors, upsertVector, type VectorKind } from "./vectors";

/** Nearest neighbours considered as link candidates, and the least similarity worth a look. */
const CANDIDATES = 6;
const MIN_SIMILARITY = 0.35;
/** Passages a concept page is written from, most recent first. */
const PASSAGES_PER_PAGE = 30;

export async function connectHighlight(
  db: D1Database,
  vectors: VectorizeIndex,
  library: Library,
  models: Models,
  itemId: string,
  highlightId: string,
): Promise<void> {
  const userId = library.userId;
  const source = await db
    .prepare(
      `SELECT h.quote, i.title, i.do_not_process, n.body AS note FROM highlights h
       JOIN items i ON i.id = h.item_id
       LEFT JOIN notes n ON n.target_type = 'highlight' AND n.target_id = h.id AND n.deleted_at IS NULL
       WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL`,
    )
    .bind(userId, highlightId)
    .first<{ quote: string; title: string | null; do_not_process: number; note: string | null }>();
  const done = () => library.jobDone(itemId, "connect", now(), highlightId).run();
  if (!source || source.do_not_process === 1) return void (await done());

  const text = source.note ? `${source.quote}\n\n${source.note}` : source.quote;
  let vector: number[] | undefined;
  try {
    [vector] = await models.embed([text], "standard");
  } catch (error) {
    if (error instanceof BudgetRefused) return void (await done());
    throw error;
  }
  if (!vector) return void (await done());
  await upsertVector(vectors, userId, "highlight", highlightId, vector, { itemId });

  try {
    const neighbours = (await queryVectors(vectors, userId, vector, 20)).filter(
      (n) =>
        n.score >= MIN_SIMILARITY &&
        n.kind !== "note" &&
        !(n.kind === "highlight" && n.id === highlightId),
    );
    const candidates = await linkCandidates(db, userId, itemId, highlightId, neighbours);
    const relationTypes = await activeRelationTypes(db, userId);
    const { links } = await proposeLinks(
      models,
      { quote: source.quote, note: source.note, itemTitle: source.title },
      candidates,
      relationTypes,
    );
    const at = now();
    const statements: D1PreparedStatement[] = [];
    for (const link of links) {
      const relation = relationTypes.find((t) => t.key === link.relationType) as RelationType & {
        id: string;
      };
      const id = newId();
      statements.push(
        db
          .prepare(
            `INSERT INTO links (id, user_id, source_type, source_id, target_type, target_id, relation_type_id,
               explanation, evidence, confidence, decided_by, created_at, updated_at)
             VALUES (?, ?, 'highlight', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            id,
            userId,
            highlightId,
            link.target.kind,
            link.target.id,
            relation.id,
            link.explanation,
            JSON.stringify(link.evidence),
            link.confidence,
            link.decidedBy,
            at,
            at,
          ),
        changeRow(db, userId, "link", id, {
          sourceType: "highlight",
          sourceId: highlightId,
          targetType: link.target.kind,
          targetId: link.target.id,
          relationType: relation.key,
          explanation: link.explanation,
          evidence: link.evidence,
          confidence: link.confidence,
          decidedBy: link.decidedBy,
          dismissed: false,
          createdAt: at,
          updatedAt: at,
        }),
      );
    }
    if (statements.length) await db.batch(statements);

    await fileUnderConcepts(
      db,
      vectors,
      models,
      userId,
      { id: highlightId, quote: source.quote, note: source.note, itemTitle: source.title },
      neighbours.filter((n) => n.kind === "concept_page").map((n) => n.id),
      links.filter((l) => l.target.kind === "highlight").map((l) => l.target.id),
    );
  } catch (error) {
    if (!(error instanceof BudgetRefused)) throw error;
  }
  await done();
}

/**
 * Neighbours as link candidates: not in the highlight's own item, not already linked or dismissed
 * from this highlight, with the text a link may quote.
 */
async function linkCandidates(
  db: D1Database,
  userId: string,
  itemId: string,
  highlightId: string,
  neighbours: { kind: VectorKind; id: string }[],
): Promise<LinkCandidate[]> {
  const { results: existing } = await db
    .prepare(
      "SELECT target_type, target_id FROM links WHERE user_id = ? AND source_type = 'highlight' AND source_id = ? AND deleted_at IS NULL",
    )
    .bind(userId, highlightId)
    .all<{ target_type: string; target_id: string }>();
  const taken = new Set(existing.map((l) => `${l.target_type}:${l.target_id}`));
  const candidates: LinkCandidate[] = [];
  for (const n of neighbours) {
    if (candidates.length >= CANDIDATES) break;
    if (taken.has(`${n.kind}:${n.id}`)) continue;
    if (n.kind === "highlight") {
      const row = await db
        .prepare(
          `SELECT h.item_id, h.quote, i.title FROM highlights h JOIN items i ON i.id = h.item_id
           WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL AND i.deleted_at IS NULL`,
        )
        .bind(userId, n.id)
        .first<{ item_id: string; quote: string; title: string | null }>();
      if (row && row.item_id !== itemId)
        candidates.push({ kind: "highlight", id: n.id, title: row.title, text: row.quote });
    } else if (n.kind === "item") {
      if (n.id === itemId) continue;
      const row = await db
        .prepare(
          `SELECT i.title, (SELECT data FROM renditions r WHERE r.item_id = i.id AND r.kind = 'summary' AND r.deleted_at IS NULL) AS summary,
             (SELECT data FROM renditions r WHERE r.item_id = i.id AND r.kind = 'key_points' AND r.deleted_at IS NULL) AS points
           FROM items i WHERE i.user_id = ? AND i.id = ? AND i.deleted_at IS NULL`,
        )
        .bind(userId, n.id)
        .first<{ title: string | null; summary: string | null; points: string | null }>();
      if (!row?.summary) continue;
      const points = row.points ? (JSON.parse(row.points) as string[]) : [];
      candidates.push({
        kind: "item",
        id: n.id,
        title: row.title,
        text: [JSON.parse(row.summary) as string, ...points].join("\n"),
      });
    } else if (n.kind === "concept_page") {
      const row = await db
        .prepare(
          "SELECT title, description, body FROM concept_pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
        )
        .bind(userId, n.id)
        .first<{ title: string; description: string; body: string }>();
      if (row)
        candidates.push({
          kind: "concept_page",
          id: n.id,
          title: row.title,
          text: `${row.description}\n\n${row.body}`,
        });
    }
  }
  return candidates;
}

export async function activeRelationTypes(
  db: D1Database,
  userId: string,
): Promise<(RelationType & { id: string })[]> {
  const { results } = await db
    .prepare(
      `SELECT id, key, name, definition FROM relation_types
       WHERE (user_id IS NULL OR user_id = ?) AND status = 'active' AND key <> 'links_to'
       ORDER BY created_at, key`,
    )
    .bind(userId)
    .all<RelationType & { id: string }>();
  return results;
}

/**
 * Adds the highlight to the concept pages it bears on and regenerates them. When it bears on none
 * but was linked to two or more highlights, the passages may found a new concept page.
 */
async function fileUnderConcepts(
  db: D1Database,
  vectors: VectorizeIndex,
  models: Models,
  userId: string,
  passage: ConceptPassage,
  nearbyPages: string[],
  linkedHighlights: string[],
): Promise<void> {
  const pages = await conceptSummaries(db, userId, nearbyPages);
  const matched = await matchConcepts(models, passage, pages);
  const at = now();
  if (matched.length) {
    await db.batch(matched.map((pageId) => membership(db, userId, pageId, passage.id, at)));
    for (const pageId of matched) await regenerateConceptPage(db, vectors, models, userId, pageId);
    return;
  }
  if (linkedHighlights.length < 2) return;
  const linked = await passagesOf(db, userId, linkedHighlights);
  const { results: titles } = await db
    .prepare("SELECT title FROM concept_pages WHERE user_id = ? AND deleted_at IS NULL")
    .bind(userId)
    .all<{ title: string }>();
  const concept = await proposeConcept(
    models,
    [passage, ...linked],
    titles.map((t) => t.title),
  );
  if (!concept) return;
  const pageId = newId();
  await db.batch([
    db
      .prepare(
        "INSERT INTO concept_pages (id, user_id, title, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(pageId, userId, concept.title, concept.description, at, at),
    changeRow(db, userId, "concept_page", pageId, {
      title: concept.title,
      description: concept.description,
      body: "",
      version: 0,
      createdAt: at,
      updatedAt: at,
    }),
    ...[passage.id, ...linked.map((p) => p.id)].map((id) => membership(db, userId, pageId, id, at)),
  ]);
  await regenerateConceptPage(db, vectors, models, userId, pageId);
}

function membership(
  db: D1Database,
  userId: string,
  pageId: string,
  highlightId: string,
  at: number,
) {
  return db
    .prepare(
      `INSERT INTO concept_page_highlights (id, user_id, concept_page_id, highlight_id, created_at)
       VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    )
    .bind(newId(), userId, pageId, highlightId, at);
}

async function conceptSummaries(db: D1Database, userId: string, ids: string[]) {
  const pages: { id: string; title: string; description: string }[] = [];
  for (const id of ids.slice(0, 5)) {
    const row = await db
      .prepare(
        "SELECT id, title, description FROM concept_pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
      )
      .bind(userId, id)
      .first<{ id: string; title: string; description: string }>();
    if (row) pages.push(row);
  }
  return pages;
}

async function passagesOf(
  db: D1Database,
  userId: string,
  highlightIds: string[],
): Promise<ConceptPassage[]> {
  const passages: ConceptPassage[] = [];
  for (const id of highlightIds) {
    const row = await db
      .prepare(
        `SELECT h.id, h.quote, i.title, n.body AS note FROM highlights h JOIN items i ON i.id = h.item_id
         LEFT JOIN notes n ON n.target_type = 'highlight' AND n.target_id = h.id AND n.deleted_at IS NULL
         WHERE h.user_id = ? AND h.id = ? AND h.deleted_at IS NULL`,
      )
      .bind(userId, id)
      .first<{ id: string; quote: string; title: string | null; note: string | null }>();
    if (row) passages.push({ id: row.id, quote: row.quote, note: row.note, itemTitle: row.title });
  }
  return passages;
}

/**
 * Writes a new version of a concept page's generated body from its passages. The previous body is
 * kept as a version. The owner's notes are separate rows and are not touched (decision 27).
 */
export async function regenerateConceptPage(
  db: D1Database,
  vectors: VectorizeIndex,
  models: Models,
  userId: string,
  pageId: string,
): Promise<void> {
  const page = await db
    .prepare(
      "SELECT title, description, body, version FROM concept_pages WHERE user_id = ? AND id = ? AND deleted_at IS NULL",
    )
    .bind(userId, pageId)
    .first<{ title: string; description: string; body: string; version: number }>();
  if (!page) return;
  const { results } = await db
    .prepare(
      `SELECT m.highlight_id AS id FROM concept_page_highlights m JOIN highlights h ON h.id = m.highlight_id
       WHERE m.user_id = ? AND m.concept_page_id = ? AND m.deleted_at IS NULL AND h.deleted_at IS NULL
       ORDER BY m.created_at DESC LIMIT ?`,
    )
    .bind(userId, pageId, PASSAGES_PER_PAGE)
    .all<{ id: string }>();
  const passages = (
    await passagesOf(
      db,
      userId,
      results.map((r) => r.id),
    )
  ).reverse();
  if (!passages.length) return;
  const body = await writeConceptPage(models, page, passages);
  const at = now();
  const version = page.version + 1;
  const statements: D1PreparedStatement[] = [];
  if (page.version > 0)
    statements.push(
      db
        .prepare(
          "INSERT INTO concept_page_versions (id, user_id, concept_page_id, version, body, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(newId(), userId, pageId, page.version, page.body, at),
    );
  statements.push(
    db
      .prepare(
        "UPDATE concept_pages SET body = ?, version = ?, generated_at = ?, updated_at = ? WHERE user_id = ? AND id = ?",
      )
      .bind(body, version, at, at, userId, pageId),
    changeRow(db, userId, "concept_page", pageId, {
      body,
      version,
      generatedAt: at,
      updatedAt: at,
    }),
    ...indexStatements(
      db,
      userId,
      "concept_page",
      pageId,
      null,
      page.title,
      `${page.description}\n${body}`,
    ),
  );
  await db.batch(statements);
  const [vector] = await models.embed(
    [`${page.title}\n${page.description}\n${body.slice(0, 4_000)}`],
    "optional",
  );
  if (vector) await upsertVector(vectors, userId, "concept_page", pageId, vector);
}

/** Embeds a note for meaning-based search, or removes its vector when the note is gone. */
export async function indexNote(
  db: D1Database,
  vectors: VectorizeIndex,
  models: Models,
  userId: string,
  noteId: string,
): Promise<void> {
  const note = await db
    .prepare(
      `SELECT n.body, n.item_id, i.do_not_process FROM notes n LEFT JOIN items i ON i.id = n.item_id
       WHERE n.user_id = ? AND n.id = ? AND n.deleted_at IS NULL`,
    )
    .bind(userId, noteId)
    .first<{ body: string; item_id: string | null; do_not_process: number | null }>();
  if (!note || note.do_not_process === 1) {
    await deleteVectors(vectors, [{ kind: "note", id: noteId }]);
    return;
  }
  try {
    const [vector] = await models.embed([note.body], "standard");
    if (vector)
      await upsertVector(
        vectors,
        userId,
        "note",
        noteId,
        vector,
        note.item_id ? { itemId: note.item_id } : {},
      );
  } catch (error) {
    if (!(error instanceof BudgetRefused)) throw error;
  }
}
