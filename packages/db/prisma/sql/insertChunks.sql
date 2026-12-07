-- Inserts a source's chunks in one statement. The arrays are parallel: one
-- entry per chunk; embeddings are vector literals ('[0.1,...]', 1536 numbers).
-- The source must belong to the workspace; the composite foreign key
-- (workspace_id, source_id) enforces it too.
-- @param {String} $1:workspaceId
-- @param {String} $2:sourceId
-- @param $3:ordinals
-- @param $4:texts
-- @param $5:embeddings
WITH inserted AS (
  INSERT INTO chunks (id, workspace_id, source_id, ordinal, text, embedding)
  SELECT uuidv7(), $1::uuid, $2::uuid, c.ordinal, c.text, c.embedding::vector(1536)
  FROM unnest($3::int[], $4::text[], $5::text[]) AS c(ordinal, text, embedding)
  RETURNING 1
)
SELECT count(*)::int AS inserted FROM inserted;
