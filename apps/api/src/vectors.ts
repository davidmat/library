/**
 * Vectors in Vectorize (docs/architecture.md, "Search": vector entries are namespaced per user).
 * Each vector's ID is `<kind>:<id>` so one index holds items, highlights, notes and concept pages.
 */

export type VectorKind = "item" | "highlight" | "note" | "concept_page";

export function vectorId(kind: VectorKind, id: string): string {
  return `${kind}:${id}`;
}

export function parseVectorId(vectorId: string): { kind: VectorKind; id: string } | null {
  const colon = vectorId.indexOf(":");
  if (colon < 1) return null;
  const kind = vectorId.slice(0, colon) as VectorKind;
  if (!["item", "highlight", "note", "concept_page"].includes(kind)) return null;
  return { kind, id: vectorId.slice(colon + 1) };
}

export async function upsertVector(
  index: VectorizeIndex,
  userId: string,
  kind: VectorKind,
  id: string,
  values: number[],
  metadata: Record<string, string> = {},
): Promise<void> {
  await index.upsert([
    { id: vectorId(kind, id), values, namespace: userId, metadata: { kind, ...metadata } },
  ]);
}

export async function deleteVectors(
  index: VectorizeIndex,
  ids: { kind: VectorKind; id: string }[],
): Promise<void> {
  if (ids.length) await index.deleteByIds(ids.map((v) => vectorId(v.kind, v.id)));
}

/** The nearest vectors in the user's namespace, best first. */
export async function queryVectors(
  index: VectorizeIndex,
  userId: string,
  values: number[],
  topK: number,
): Promise<{ kind: VectorKind; id: string; score: number }[]> {
  const { matches } = await index.query(values, { topK, namespace: userId });
  return matches.flatMap((match) => {
    const parsed = parseVectorId(match.id);
    return parsed ? [{ ...parsed, score: match.score }] : [];
  });
}
