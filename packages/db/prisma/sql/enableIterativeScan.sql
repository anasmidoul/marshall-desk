-- Lets the HNSW scan keep going until the workspace filter yields enough rows
-- (pgvector 0.8). Transaction-local (third argument true), so it is safe on the
-- pooled connection. Takes the workspace ID only to follow the TypedSQL rule;
-- it reads no rows.
-- @param {String} $1:workspaceId
SELECT set_config('hnsw.iterative_scan', 'relaxed_order', true) AS "iterativeScan",
       $1::uuid AS "workspaceId";
