/**
 * Collections: manual, many-to-many groupings of items (docs/product-spec.md). Milestone 4 builds
 * what the save confirmation needs: list, create, and set the Collections an item is in. Browsing,
 * the "not for publication" switch and the rest follow in milestone 5 (decision 120).
 *
 * Every query filters on the user, and every write is in a D1 batch with its change-log row.
 */
import type { Collection } from "@library/schema";
import { changeRow } from "./changes";
import { newId, now } from "./util";

interface CollectionRow {
  id: string;
  name: string;
  not_for_publication: number;
  created_at: number;
  updated_at: number;
}

function toCollection(row: CollectionRow): Collection {
  return {
    id: row.id,
    name: row.name,
    notForPublication: row.not_for_publication === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class Collections {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
  ) {}

  /** Most recently used first, then by name. */
  async list(): Promise<Collection[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, name, not_for_publication, created_at, updated_at FROM collections
         WHERE user_id = ? AND deleted_at IS NULL ORDER BY used_at DESC, name COLLATE NOCASE`,
      )
      .bind(this.userId)
      .all<CollectionRow>();
    return results.map(toCollection);
  }

  /** Creates a Collection, or returns the existing one with the same name (any letter case). */
  async create(name: string): Promise<{ collection: Collection; created: boolean }> {
    const existing = await this.db
      .prepare(
        `SELECT id, name, not_for_publication, created_at, updated_at FROM collections
         WHERE user_id = ? AND name = ? COLLATE NOCASE AND deleted_at IS NULL`,
      )
      .bind(this.userId, name)
      .first<CollectionRow>();
    if (existing) return { collection: toCollection(existing), created: false };
    const at = now();
    const collection: Collection = {
      id: newId(),
      name,
      notForPublication: false,
      createdAt: at,
      updatedAt: at,
    };
    await this.db.batch([
      this.db
        .prepare(
          "INSERT INTO collections (id, user_id, name, used_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(collection.id, this.userId, name, at, at, at),
      changeRow(this.db, this.userId, "collection", collection.id, {
        name,
        notForPublication: false,
        createdAt: at,
        updatedAt: at,
      }),
    ]);
    return { collection, created: true };
  }

  /** The IDs of the Collections an item is in. */
  async ofItem(itemId: string): Promise<string[]> {
    const { results } = await this.db
      .prepare(
        `SELECT collection_id FROM collection_items WHERE user_id = ? AND item_id = ? AND deleted_at IS NULL
         ORDER BY created_at`,
      )
      .bind(this.userId, itemId)
      .all<{ collection_id: string }>();
    return results.map((row) => row.collection_id);
  }

  /**
   * Puts an item in exactly these Collections: adds the missing memberships and removes (softly)
   * the others. Returns null when a Collection is not the user's.
   */
  async setForItem(itemId: string, collectionIds: string[]): Promise<string[] | null> {
    const wanted = [...new Set(collectionIds)];
    const owned = await this.list();
    const ownedIds = new Set(owned.map((collection) => collection.id));
    if (wanted.some((id) => !ownedIds.has(id))) return null;

    const { results: current } = await this.db
      .prepare(
        "SELECT id, collection_id FROM collection_items WHERE user_id = ? AND item_id = ? AND deleted_at IS NULL",
      )
      .bind(this.userId, itemId)
      .all<{ id: string; collection_id: string }>();
    const have = new Set(current.map((row) => row.collection_id));
    const at = now();
    const statements: D1PreparedStatement[] = [];
    for (const collectionId of wanted.filter((id) => !have.has(id))) {
      const id = newId();
      statements.push(
        this.db
          .prepare(
            "INSERT INTO collection_items (id, user_id, collection_id, item_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
          )
          .bind(id, this.userId, collectionId, itemId, at, at),
        this.db
          .prepare("UPDATE collections SET used_at = ? WHERE user_id = ? AND id = ?")
          .bind(at, this.userId, collectionId),
        changeRow(this.db, this.userId, "collection_item", id, {
          collectionId,
          itemId,
          createdAt: at,
          updatedAt: at,
        }),
      );
    }
    for (const row of current.filter((row) => !wanted.includes(row.collection_id)))
      statements.push(
        this.db
          .prepare(
            "UPDATE collection_items SET deleted_at = ?, updated_at = ? WHERE user_id = ? AND id = ?",
          )
          .bind(at, at, this.userId, row.id),
        changeRow(this.db, this.userId, "collection_item", row.id, {}, "delete"),
      );
    if (statements.length) await this.db.batch(statements);
    return wanted;
  }
}
