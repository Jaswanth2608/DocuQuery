-- ============================================================
-- Vector Search Function for DocuQuery
-- Uses BAAI/bge-small-en-v1.5 embeddings (384 dimensions)
-- Run in Supabase SQL Editor AFTER database-schema.sql
-- ============================================================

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
