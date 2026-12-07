/** Width of `chunks.embedding` (vector(1536)); must equal EMBEDDING_DIMENSIONS in packages/shared. */
export const VECTOR_DIMENSIONS = 1536;

/**
 * A pgvector literal ('[0.1,0.2,...]') for the TypedSQL functions, which take
 * embeddings as text. Refuses anything but 1536 finite numbers, so a wrong
 * embedding model fails here rather than in Postgres.
 */
export function toVectorLiteral(embedding: readonly number[]): string {
  if (embedding.length !== VECTOR_DIMENSIONS) {
    throw new Error(
      `Expected an embedding of ${VECTOR_DIMENSIONS} numbers, got ${embedding.length}.`,
    );
  }
  for (const value of embedding) {
    if (!Number.isFinite(value)) {
      throw new Error("Embeddings must contain only finite numbers.");
    }
  }
  return `[${embedding.join(",")}]`;
}
