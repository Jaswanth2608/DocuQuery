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

const RETRIEVAL_COUNT = 10; // top-k chunks for vector search
const SINGLE_DOC_RETRIEVAL = 5; // top-k for single-document search
const VECTOR_THRESHOLD = 0.30; // minimum cosine similarity for vector results
const KEYWORD_BONUS = 0.15; // bonus score for chunks containing query keywords

/**
 * Extract meaningful keywords from a query for keyword fallback search.
 * Filters out common stop words and short tokens.
 */
function extractKeywords(query) {
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
    'should', 'may', 'might', 'can', 'shall', 'to', 'of', 'in', 'for',
    'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through', 'during',
    'before', 'after', 'above', 'below', 'between', 'out', 'off', 'over',
    'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when',
    'where', 'why', 'how', 'all', 'both', 'each', 'few', 'more', 'most',
    'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same',
    'so', 'than', 'too', 'very', 'just', 'because', 'but', 'and', 'or',
    'if', 'while', 'what', 'which', 'who', 'whom', 'this', 'that',
    'these', 'those', 'it', 'its', 'i', 'me', 'my', 'we', 'our',
    'you', 'your', 'he', 'him', 'his', 'she', 'her', 'they', 'them',
    'their', 'about', 'up', 'also', 'like', 'get', 'got', 'make',
    // Generic terms that match too many chunks — only use for vector, not keyword
    'project', 'projects', 'list', 'listed', 'document', 'documents',
    'using', 'based', 'data', 'analysis', 'tool', 'system', 'application',
    'level', 'beginner', 'intermediate', 'advanced', 'idea', 'file',
  ]);
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s\-/+().]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 2 && !stopWords.has(w));
}

/**
 * Find chunks containing query keywords via SQL LIKE.
 * Returns chunks with a keyword_match_score.
 */
async function keywordSearch(userId, keywords, excludeIds, limit = 10) {
  if (!keywords || keywords.length === 0) return [];

  // Build LIKE conditions — each keyword must appear
  const likeConditions = keywords.map(k => `dc.content ILIKE '%${k.replace(/'/g, "''")}%'`);
  const whereClause = likeConditions.join(' AND ');

  // Try the RPC first; fall back to JS filtering if it doesn't exist
  let rpcData = null;
  let rpcError = null;
  try {
    const rpcResult = await supabase.rpc('search_chunks_by_keywords', {
      p_user_id: userId,
      p_keywords: keywords,
      p_limit: limit,
    });
    rpcData = rpcResult.data;
    rpcError = rpcResult.error;
  } catch {
    rpcError = 'function_not_found';
  }

  if (!rpcError && rpcData) {
    return rpcData;
  }

  // Fallback: fetch user's chunks and filter in JS
    // We'll do a direct ILIKE search via Supabase
    // Since Supabase JS client doesn't support raw SQL easily,
    // we'll use a different approach: fetch all user chunks and filter in JS
    const { data: allChunks } = await supabase
      .from('document_chunks')
      .select('id, document_id, content, page_number, chunk_index')
      .limit(200);

    if (!allChunks) return [];

    // Filter by user ownership via documents table
    const { data: userDocIds } = await supabase
      .from('documents')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'ready');

    const allowedIds = new Set((userDocIds || []).map(d => d.id));
    const excludeSet = new Set(excludeIds || []);

    return allChunks
      .filter(c => allowedIds.has(c.document_id) && !excludeSet.has(c.id))
      .map(c => {
        const contentLower = c.content.toLowerCase();
        const matchedKeywords = keywords.filter(k => contentLower.includes(k));
        if (matchedKeywords.length === 0) return null;
        return {
          ...c,
          similarity: 0, // will be boosted later
          keyword_score: matchedKeywords.length / keywords.length,
          matched_keywords: matchedKeywords,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.keyword_score - a.keyword_score)
      .slice(0, limit);
}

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
      match_count: SINGLE_DOC_RETRIEVAL,
    }
  );

  if (searchErr) {
    console.error('[RAG] Search failed:', searchErr);
    throw new Error(`Vector search failed: ${searchErr.message}`);
  }

  timings.retrieval_ms = Date.now() - timings.retrieval_start;

  // Filter by similarity threshold
  const relevantChunks = (chunks || []).filter(
    (c) => c.similarity >= VECTOR_THRESHOLD
  );

  console.log(
    `[RAG] Retrieved ${chunks?.length || 0} chunks, ` +
    `${relevantChunks.length} above threshold (${VECTOR_THRESHOLD})`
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

Formatting rules:
- Use Markdown formatting to structure your answer clearly.
- Use **bold** for key terms, values, and important findings.
- Use bullet points (- item) when listing multiple items.
- Use numbered lists (1. item) for sequential information.
- Write in clear, separate paragraphs.
- If the document has distinct sections that answer different parts of the question, use short headings (## Heading).

Content rules:
- Base your answer strictly on the provided context.
- If the context does not contain enough information, say so clearly.
- Do not make up or hallucinate information.
- IMPORTANT: Every factual claim MUST include a [Source N] citation. Place [Source N] immediately after the statement it supports.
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

/**
 * Answer a question by searching across ALL of the user's ready documents.
 * Uses HYBRID retrieval: vector similarity + keyword matching.
 *
 * @param {string} userId    — authenticated user ID
 * @param {string} question  — user's question
 * @returns {{ answer: string, sources: Array, timings: object }}
 */
export async function answerQuestionGlobally(userId, question) {
  const timings = {};
  const t0 = Date.now();

  // ── 1. Embed the question (BGE 384-dim) ─────────────────────
  let queryEmbedding;
  try {
    timings.retrieval_start = Date.now();
    [queryEmbedding] = await generateEmbeddings([question.trim()]);
    timings.embed_ms = Date.now() - timings.retrieval_start;
  } catch (err) {
    throw new Error(`Failed to embed question: ${err.message}`);
  }

  // ── 2. Vector search across ALL user documents ────────────────
  const { data: vectorChunks, error: searchErr } = await supabase.rpc(
    'match_document_chunks',
    {
      query_embedding: queryEmbedding,
      match_user_id: userId,
      match_document_id: null,
      match_count: RETRIEVAL_COUNT,
    }
  );

  if (searchErr) {
    console.error('[RAG Global] Search failed:', searchErr);
    throw new Error(`Vector search failed: ${searchErr.message}`);
  }

  timings.vector_ms = Date.now() - timings.retrieval_start;

  // Filter vector results by threshold
  const vectorHits = (vectorChunks || []).filter(
    (c) => c.similarity >= VECTOR_THRESHOLD
  );

  console.log(`[RAG Global] Vector: ${vectorChunks?.length || 0} retrieved, ${vectorHits.length} above threshold (${VECTOR_THRESHOLD})`);

  // ── 3. Keyword fallback search ───────────────────────────────
  const keywords = extractKeywords(question);
  const vectorIds = new Set(vectorHits.map(c => c.chunk_id));

  let keywordHits = [];
  if (keywords.length >= 2) {
    keywordHits = await keywordSearch(userId, keywords, [...vectorIds], RETRIEVAL_COUNT);
    console.log(`[RAG Global] Keyword: ${keywordHits.length} chunks matched [${keywords.join(', ')}]`);
  }

  timings.retrieval_ms = Date.now() - timings.retrieval_start;

  // ── 4. Merge and deduplicate results ─────────────────────────
  const mergedChunks = new Map(); // chunk_id → chunk with combined score

  // Add vector hits with their similarity score
  for (const c of vectorHits) {
    mergedChunks.set(c.chunk_id, {
      ...c,
      combined_score: c.similarity,
      source: 'vector',
    });
  }

  // Add keyword hits — boost score for keyword matches
  for (const c of keywordHits) {
    const existing = mergedChunks.get(c.id);
    if (existing) {
      // Already found by vector — boost its score
      existing.combined_score = Math.min(1.0, existing.combined_score + KEYWORD_BONUS);
      existing.source = 'both';
    } else {
      // Only found by keyword — add with boosted score
      mergedChunks.set(c.id, {
        chunk_id: c.id,
        document_id: c.document_id,
        content: c.content,
        page_number: c.page_number,
        chunk_index: c.chunk_index,
        similarity: 0,
        combined_score: KEYWORD_BONUS + (c.keyword_score || 0) * 0.2,
        source: 'keyword',
      });
    }
  }

  // Sort by combined score, take top results
  const allChunks = [...mergedChunks.values()]
    .sort((a, b) => b.combined_score - a.combined_score)
    .slice(0, RETRIEVAL_COUNT);

  // Filter: require vector threshold OR strong keyword match (>=2 meaningful keywords)
  const relevantChunks = allChunks.filter(c =>
    c.combined_score >= VECTOR_THRESHOLD ||
    (c.source === 'keyword' && c.matched_keywords && c.matched_keywords.length >= 2)
  );

  console.log(
    `[RAG Global] Merged: ${allChunks.length} candidates, ${relevantChunks.length} relevant ` +
    `(vector: ${vectorHits.length}, keyword: ${keywordHits.length}, both: ${relevantChunks.filter(c=>c.source==='both').length})`
  );

  if (relevantChunks.length === 0) {
    return {
      answer:
        "I couldn't find relevant information in your documents to answer this question. " +
        'Try uploading more documents or rephrasing your question.',
      sources: [],
      timings: { total_ms: Date.now() - t0, ...timings },
    };
  }

  // ── 5. Fetch document filenames ──────────────────────────────
  const docIds = [...new Set(relevantChunks.map((c) => c.document_id))];
  const { data: docs } = await supabase
    .from('documents')
    .select('id, filename')
    .in('id', docIds)
    .eq('user_id', userId);

  const docMap = {};
  (docs || []).forEach((d) => { docMap[d.id] = d.filename; });

  // ── 6. Build context for LLM ────────────────────────────────
  const contextBlocks = relevantChunks.map((chunk, i) => {
    const filename = docMap[chunk.document_id] || 'Unknown document';
    const page = chunk.page_number ? ` (Page ${chunk.page_number})` : '';
    return `[Source ${i + 1}] ${filename}${page}\n${chunk.content}`;
  });

  const context = contextBlocks.join('\n\n---\n\n');

  // ── 7. Generate answer with LLM ─────────────────────────────
  const systemPrompt = `You are a helpful document analysis assistant. Answer the user's question using ONLY the provided document context from the user's uploaded files.

Formatting rules:
- Use Markdown formatting to structure your answer clearly.
- Use **bold** for key terms, values, and important findings.
- Use bullet points (- item) when listing multiple items.
- Use numbered lists (1. item) for sequential information.
- Write in clear, separate paragraphs.
- If information comes from multiple documents, organize by document with short labels.

Content rules:
- Base your answer strictly on the provided context.
- If the context does not contain enough information, say clearly: "I couldn't find this information in your documents."
- Do not make up or hallucinate information.
- IMPORTANT: Every factual claim MUST include a [Source N] citation. Place [Source N] immediately after the statement it supports.
- When mentioning a document, use its filename.
- Be concise and accurate.
- If the question can be answered from multiple documents, mention which document each piece of information comes from.`;

  const userPrompt = `The user has uploaded multiple documents. Below is relevant context retrieved from across their documents:

--- BEGIN DOCUMENT CONTEXT ---
${context}
--- END DOCUMENT CONTEXT ---

Question: ${question}

Answer the question using only the document context above. Cite sources using [Source N] when referencing specific information. If the answer cannot be found in the context, say so clearly.`;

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

  // ── 8. Extract cited sources from the answer ─────────────────
  // Parse [Source N] references from the LLM answer
  const citedSourceNums = new Set();
  const sourcePattern = /\[Source\s+(\d+)\]/gi;
  let match;
  while ((match = sourcePattern.exec(answer)) !== null) {
    citedSourceNums.add(parseInt(match[1], 10));
  }

  // Determine if the answer is a "not found" response
  const answerLower = answer.toLowerCase();
  const isNotFound =
    answerLower.includes("couldn't find") ||
    answerLower.includes('not found') ||
    answerLower.includes('not contain') ||
    answerLower.includes('no information') ||
    answerLower.includes('don\'t have') ||
    answerLower.includes('do not have') ||
    answerLower.includes('not available') ||
    answerLower.includes('cannot find') ||
    answerLower.includes('no relevant');

  // Build sources: only include cited sources (or all if no citations and not "not found")
  let sources;
  if (isNotFound || citedSourceNums.size === 0) {
    // Not found or no citations — show empty sources
    sources = [];
  } else {
    // Only show sources that were actually cited in the answer
    sources = relevantChunks
      .map((chunk, i) => ({
        chunk_id: chunk.chunk_id,
        document_id: chunk.document_id,
        filename: docMap[chunk.document_id] || 'Unknown',
        content: chunk.content.substring(0, 300) + (chunk.content.length > 300 ? '...' : ''),
        similarity: Math.round((chunk.combined_score || chunk.similarity) * 1000) / 1000,
        page_number: chunk.page_number,
        chunk_index: chunk.chunk_index,
        _sourceNum: i + 1,
      }))
      .filter(s => citedSourceNums.has(s._sourceNum))
      .map(({ _sourceNum, ...rest }) => rest);
  }

  timings.total_ms = Date.now() - t0;

  console.log(
    `[RAG Global] Answer: ${answer.length} chars, ${sources.length} cited sources, ` +
    `total ${timings.total_ms}ms (embed: ${timings.embed_ms}ms, ` +
    `retrieve: ${timings.retrieval_ms}ms, llm: ${timings.llm_ms}ms)`
  );

  return { answer, sources, timings };
}
