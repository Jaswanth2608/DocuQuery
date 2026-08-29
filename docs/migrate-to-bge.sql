-- ============================================================
-- MIGRATION: Switch from OpenAI (1536) to BGE-small-en-v1.5 (384)
-- Run in Supabase SQL Editor
-- ============================================================

-- 1. Check current column definition (for your reference)
-- SELECT column_name, data_type, udt_name
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'document_chunks' AND column_name = 'embedding';

-- 2. Drop the existing IVFFlat index (tied to 1536 dimensions)
DROP INDEX IF EXISTS idx_document_chunks_embedding;

-- 3. Clear old 1536-dimensional embeddings (they cannot be reused)
--    This preserves chunk text/content — only the vector values are cleared
UPDATE public.document_chunks SET embedding = NULL WHERE embedding IS NOT NULL;

-- 4. Change the embedding column from vector(1536) to vector(384)
ALTER TABLE public.document_chunks
  ALTER COLUMN embedding TYPE extensions.vector(384);

-- 5. Recreate the IVFFlat index for 384 dimensions
--    IVFFlat requires at least `lists` rows to build.
--    If you have fewer than 20 rows, the chunks will still work
--    (sequential scan); the index kicks in once you have enough data.
DO $$
BEGIN
  IF (SELECT count(*) FROM public.document_chunks) >= 20 THEN
    CREATE INDEX idx_document_chunks_embedding
      ON public.document_chunks
      USING ivfflat (embedding extensions.vector_cosine_ops)
      WITH (lists = 20);
  END IF;
END $$;

-- 6. Update the vector search function for 384 dimensions
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  query_embedding extensions.vector(384),
  match_user_id UUID,
  match_document_id UUID DEFAULT NULL,
  match_count INT DEFAULT 5
)
RETURNS TABLE (
  chunk_id UUID,
  document_id UUID,
  content TEXT,
  similarity FLOAT,
  page_number INT,
  chunk_index INT
)
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  RETURN QUERY
  SELECT
    dc.id AS chunk_id,
    dc.document_id,
    dc.content,
    1 - (dc.embedding <=> query_embedding) AS similarity,
    dc.page_number,
    dc.chunk_index
  FROM public.document_chunks dc
  JOIN public.documents d ON d.id = dc.document_id
  WHERE d.user_id = match_user_id
    AND dc.embedding IS NOT NULL
    AND (match_document_id IS NULL OR dc.document_id = match_document_id)
  ORDER BY dc.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- ============================================================
-- AFTER RUNNING: Re-upload your documents to generate 384-dim
-- BGE embeddings. Old chunk text is preserved but vectors are NULL.
-- ============================================================
