/**
 * RAG Service — Retrieval-Augmented Generation pipeline.
 *
 * Flow:
 *   User question
 *   → BGE embedding (384-dim)
 *   → pgvector similarity search
 *   → Retrieve top-k relevant chunks
 *   → Build context prompt
 *   → LLM generates answer grounded in context
 *   → Return answer + source citations
 */

import supabase from '../config/supabase.js';
import { generateEmbeddings } from './embeddings.js';
import { chatCompletion } from './llm.js';

const RETRIEVAL_COUNT = 5; // top-k chunks to retrieve
const SIMILARITY_THRESHOLD = 0.2; // minimum cosine similarity to include

/**
 * Answer a question about a document using RAG.
 *
 * @param {string} userId      — authenticated user ID (for ownership check)
 * @param {string} documentId  — target document
 * @param {string} question    — user's question
 * @returns {{ answer: string, sources: Array, timings: object }}
 */
export async function answerQuestion(userId, documentId, question) {
  const timings = {};
  const t0 = Date.now();

  // ── 1. Verify document ownership ────────────────────────────────
  const { data: doc, error: docErr } = await supabase
    .from('documents')
    .select('id, filename, status')
    .eq('id', documentId)
    .eq('user_id', userId)
    .single();

  if (docErr || !doc) {
    throw new Error('Document not found or access denied');
  }
  if (doc.status !== 'ready') {
    throw new Error(`Document is not ready for Q&A (status: ${doc.status})`);
  }

  // ── 2. Embed the question (BGE 384-dim) ─────────────────────────
  let queryEmbedding;
  try {
    timings.retrieval_start = Date.now();
    [queryEmbedding] = await generateEmbeddings([question.trim()]);
    timings.embed_ms = Date.now() - timings.retrieval_start;
  } catch (err) {
    throw new Error(`Failed to embed question: ${err.message}`);
  }

  // ── 3. Vector search via pgvector ───────────────────────────────
  const { data: chunks, error: searchErr } = await supabase.rpc(
    'match_document_chunks',
    {
      query_embedding: queryEmbedding,
      match_user_id: userId,
      match_document_id: documentId,
      match_count: RETRIEVAL_COUNT,
    }
  );

  if (searchErr) {
    console.error('[RAG] Search failed:', searchErr);
    throw new Error(`Vector search failed: ${searchErr.message}`);
  }

  timings.retrieval_ms = Date.now() - timings.retrieval_start;

  // Filter by similarity threshold
  const relevantChunks = (chunks || []).filter(
    (c) => c.similarity >= SIMILARITY_THRESHOLD
  );

  console.log(
    `[RAG] Retrieved ${chunks?.length || 0} chunks, ` +
    `${relevantChunks.length} above threshold (${SIMILARITY_THRESHOLD})`
  );

  if (relevantChunks.length === 0) {
    return {
      answer:
        "I couldn't find relevant information in this document to answer your question. " +
        'The document may not contain content related to your query.',
      sources: [],
      timings: { total_ms: Date.now() - t0, ...timings },
    };
  }

  // ── 4. Build context from retrieved chunks ──────────────────────
  const contextBlocks = relevantChunks.map((chunk, i) => {
    const page = chunk.page_number ? ` (Page ${chunk.page_number})` : '';
    return `[Source ${i + 1}]${page}\n${chunk.content}`;
  });

  const context = contextBlocks.join('\n\n---\n\n');

  // ── 5. Generate answer with LLM ─────────────────────────────────
  const systemPrompt = `You are a helpful document analysis assistant. Answer the user's question using ONLY the provided document context. 

Rules:
- Base your answer strictly on the provided context.
- If the context does not contain enough information, say so clearly.
- Do not make up or hallucinate information.
- Cite your sources using [Source N] notation when referencing specific information.
- Be concise and accurate.`;

  const userPrompt = `Document: ${doc.filename}

--- BEGIN DOCUMENT CONTEXT ---
${context}
--- END DOCUMENT CONTEXT ---

Question: ${question}

Answer the question using the document context above. Cite sources using [Source N] when referencing specific information.`;

  timings.llm_start = Date.now();

  let answer;
  try {
    answer = await chatCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]);
  } catch (err) {
    throw new Error(`LLM generation failed: ${err.message}`);
  }

  timings.llm_ms = Date.now() - timings.llm_start;
  timings.total_ms = Date.now() - t0;

  console.log(
    `[RAG] Answer generated: ${answer.length} chars, ` +
    `total ${timings.total_ms}ms (embed: ${timings.embed_ms}ms, ` +
    `retrieve: ${timings.retrieval_ms}ms, llm: ${timings.llm_ms}ms)`
  );

  // ── 6. Build sources array for citations ────────────────────────
  const sources = relevantChunks.map((chunk) => ({
    chunk_id: chunk.chunk_id,
    document_id: chunk.document_id,
    content: chunk.content.substring(0, 300) + (chunk.content.length > 300 ? '...' : ''),
    similarity: Math.round(chunk.similarity * 1000) / 1000,
    page_number: chunk.page_number,
    chunk_index: chunk.chunk_index,
  }));

  return { answer, sources, timings };
}
