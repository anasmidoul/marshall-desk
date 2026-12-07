-- The closest chunks of one workspace to a query embedding (cosine), with their
-- source titles. The threshold and the limit are applied by the caller's
-- arguments; ORDER BY keeps the raw distance operator so the HNSW index is used.
-- Run inside a transaction after enableIterativeScan, so a selective workspace
-- filter still finds enough rows.
-- @param {String} $1:workspaceId
-- @param {String} $2:embedding A vector literal, '[0.1,0.2,...]' (1536 numbers)
-- @param {Float} $3:minSimilarity
-- @param {Int} $4:limit
SELECT
  c.id,
  c.source_id AS "sourceId",
  s.title AS "sourceTitle",
  c.ordinal,
  c.text,
  (1 - (c.embedding <=> $2::text::vector(1536)))::float8 AS similarity
FROM chunks c
JOIN knowledge_sources s
  ON s.workspace_id = c.workspace_id AND s.id = c.source_id
WHERE c.workspace_id = $1::uuid
  AND s.workspace_id = $1::uuid
  AND (1 - (c.embedding <=> $2::text::vector(1536))) >= $3::float8
ORDER BY c.embedding <=> $2::text::vector(1536)
LIMIT $4::int;
