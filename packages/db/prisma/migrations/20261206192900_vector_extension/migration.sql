-- pgvector, for knowledge chunk embeddings (Chunk.embedding, vector(1536)).
-- Prisma can't declare extensions without a preview feature, so it lives here.
-- Created by the owner role in the public schema; its types, functions and
-- operators are usable by app_runtime through PUBLIC's default grants.
CREATE EXTENSION IF NOT EXISTS vector;
