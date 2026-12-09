/**
 * Moves a D1 database to another region (decision 380). D1 cannot change a database's location
 * once it exists, so a move is a new database, created with a location hint, and a copy of every
 * row. `provision.ts` calls it when the Wrangler config names a database from `MOVES` that does
 * not exist yet: the deploy that first names it creates it, copies the old one into it, and
 * deploys the Worker on it. The old database is left as it was, as a backup.
 *
 * The copy goes through D1's REST API, not `wrangler d1 export`, because export refuses databases
 * with virtual tables and the search index is an FTS5 table. Shadow tables of FTS5 are rebuilt by
 * inserting into the virtual table. Indexes and triggers are created after the rows, so triggers
 * do not fire twice for copied rows.
 */
import type { Api } from "./provision.ts";

/** Databases to create by copying another one, by new name. */
export const MOVES: Record<string, { from: string; location: string }> = {
  "library-staging-weur": { from: "library-staging", location: "weur" },
  "library-production-weur": { from: "library-production", location: "weur" },
};

export type SchemaRow = { type: string; name: string; tbl_name: string; sql: string };

const FTS_SHADOW = ["_data", "_idx", "_content", "_docsize", "_config"];

/** Tables, indexes and triggers to recreate, in the order to create them. */
export function plan(schema: SchemaRow[]) {
  const virtual = schema
    .filter((row) => row.type === "table" && /^CREATE VIRTUAL TABLE/i.test(row.sql))
    .map((row) => row.name);
  const internal = (name: string) =>
    name.startsWith("_cf_") ||
    name.startsWith("sqlite_") ||
    virtual.some((v) => FTS_SHADOW.some((suffix) => name === `${v}${suffix}`));
  const kept = schema.filter((row) => !internal(row.name) && !internal(row.tbl_name));
  return {
    tables: kept.filter((row) => row.type === "table"),
    virtual: new Set(virtual),
    after: [
      ...kept.filter((row) => row.type === "index"),
      ...kept.filter((row) => row.type === "view"),
      ...kept.filter((row) => row.type === "trigger"),
    ],
  };
}

/** Table names ordered so that a table comes after the tables its foreign keys point to. */
export function copyOrder(tables: string[], references: Record<string, string[]>): string[] {
  const order: string[] = [];
  const seen = new Set<string>();
  const visit = (name: string, path: Set<string>) => {
    if (seen.has(name) || path.has(name) || !tables.includes(name)) return;
    path.add(name);
    for (const parent of references[name] ?? []) if (parent !== name) visit(parent, path);
    path.delete(name);
    seen.add(name);
    order.push(name);
  };
  for (const name of tables) visit(name, new Set());
  return order;
}

type Raw = { columns: string[]; rows: unknown[][] };
type Statement = { sql: string; params?: unknown[] };

function d1(api: Api, id: string) {
  return {
    async rows(sql: string, params: unknown[] = []): Promise<Raw> {
      const response = await api("POST", `/d1/database/${id}/raw`, { sql, params });
      const [first] = response.result as { results: Raw }[];
      if (!first) throw new Error(`D1 gave no result for: ${sql}`);
      return first.results;
    },
    async batch(statements: Statement[]) {
      if (statements.length > 0)
        await api("POST", `/d1/database/${id}/query`, { batch: statements });
    },
  };
}

const quoteName = (name: string) => `"${name.replaceAll('"', '""')}"`;
const PAGE = 200;
/** Keeps one REST call well under D1's limits on request size. */
const BATCH_BYTES = 900_000;

/** Copies every row of `fromId` into the empty database `toId`, then checks the row counts. */
export async function copyDatabase(
  api: Api,
  fromId: string,
  toId: string,
  log: (line: string) => void,
) {
  const from = d1(api, fromId);
  const to = d1(api, toId);
  const schema = (
    await from.rows(
      "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid",
    )
  ).rows.map(([type, name, tbl_name, sql]) => ({ type, name, tbl_name, sql }) as SchemaRow);
  const { tables, virtual, after } = plan(schema);

  await to.batch(tables.map((row) => ({ sql: row.sql })));

  const references: Record<string, string[]> = {};
  for (const table of tables) {
    const keys = await from.rows(`SELECT "table" FROM pragma_foreign_key_list(?)`, [table.name]);
    references[table.name] = keys.rows.map(([parent]) => String(parent));
  }
  const names = tables.map((t) => t.name);
  const order = [
    ...copyOrder(
      names.filter((n) => !virtual.has(n)),
      references,
    ),
    ...names.filter((n) => virtual.has(n)),
  ];

  for (const table of order) {
    const info = await from.rows("SELECT name FROM pragma_table_info(?)", [table]);
    const columns = info.rows.map(([name]) => quoteName(String(name)));
    // Each value travels as its SQLite type and a JSON-safe form, so a blob stays a blob, text in
    // a BLOB column stays text, and a whole REAL stays REAL.
    if (columns.length * 2 > 100) throw new Error(`${table} has more columns than D1 can bind`);
    const select = columns
      .map((c) => `typeof(${c}), CASE typeof(${c}) WHEN 'blob' THEN hex(${c}) ELSE ${c} END`)
      .join(", ");
    const values = columns
      .map((_, i) => {
        const [type, value] = [`?${2 * i + 1}`, `?${2 * i + 2}`];
        return `CASE ${type} WHEN 'blob' THEN unhex(${value}) WHEN 'real' THEN CAST(${value} AS REAL) ELSE ${value} END`;
      })
      .join(", ");
    const insert = `INSERT INTO ${quoteName(table)} (${columns.join(", ")}) VALUES (${values})`;
    let copied = 0;
    for (let offset = 0; ; offset += PAGE) {
      const page = await from.rows(
        `SELECT ${select} FROM ${quoteName(table)} LIMIT ${PAGE} OFFSET ${offset}`,
      );
      let batch: Statement[] = [];
      let bytes = 0;
      for (const row of page.rows) {
        const size = JSON.stringify(row).length;
        if (batch.length > 0 && bytes + size > BATCH_BYTES) {
          await to.batch(batch);
          batch = [];
          bytes = 0;
        }
        batch.push({ sql: insert, params: row });
        bytes += size;
      }
      await to.batch(batch);
      copied += page.rows.length;
      if (page.rows.length < PAGE) break;
    }
    log(`  ${table}: ${copied} rows`);
  }

  await to.batch(after.map((row) => ({ sql: row.sql })));

  const mismatched: string[] = [];
  for (const table of order) {
    const count = async (db: ReturnType<typeof d1>) =>
      Number((await db.rows(`SELECT count(*) FROM ${quoteName(table)}`)).rows[0]?.[0]);
    const [a, b] = [await count(from), await count(to)];
    if (a !== b) mismatched.push(`${table} (${a} rows, copied ${b})`);
  }
  // Rows written to the old database while the copy ran show up here; the deploy stops.
  if (mismatched.length > 0) throw new Error(`Copy is incomplete: ${mismatched.join(", ")}`);
  const broken = await to.rows("SELECT count(*) FROM pragma_foreign_key_check");
  if (Number(broken.rows[0]?.[0]) > 0) throw new Error("Copy breaks foreign keys");
  log(`Copied ${order.length} tables`);
}
