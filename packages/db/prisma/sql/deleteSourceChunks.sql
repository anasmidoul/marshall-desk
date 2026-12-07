-- Deletes every chunk of one source in one workspace.
-- @param {String} $1:workspaceId
-- @param {String} $2:sourceId
WITH deleted AS (
  DELETE FROM chunks WHERE workspace_id = $1::uuid AND source_id = $2::uuid
  RETURNING 1
)
SELECT count(*)::int AS deleted FROM deleted;
