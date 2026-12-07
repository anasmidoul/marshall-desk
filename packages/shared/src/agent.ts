/**
 * The embedding model shared by ingestion (functions/ingest) and the agent
 * pipeline (apps/web): queries and chunks must be embedded by the same model,
 * and its width is fixed by the database column `chunks.embedding vector(1536)`.
 * Changing it means a migration and re-embedding every knowledge source.
 */
export const EMBEDDING_MODEL = "text-embedding-3-small";
export const EMBEDDING_DIMENSIONS = 1536;

/** What a visitor message was classified as (GLOSSARY "Message class"). */
export const MESSAGE_CLASSES = ["on_topic", "small_talk", "off_topic"] as const;
export type MessageClass = (typeof MESSAGE_CLASSES)[number];
