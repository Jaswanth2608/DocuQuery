/**
 * Document Comparison Service
 *
 * Flow:
 *   Document A → BGE → pgvector → chunks A
 *   Document B → BGE → pgvector → chunks B
 *   → Build comparison context
 *   → LLM generates structured comparison
 *   → Validate & return
 */

import supabase from '../config/supabase.js';
import { generateEmbeddings } from './embeddings.js';
import { chatCompletion } from './llm.js';
import { getComparisonSchema } from './comparisonSchemas.js';

const RETRIEVAL_COUNT = 6;

/**
 * Compare two documents.
 */
export async function compareDocuments(userId, docIdA, docIdB, type) {
  const t0 = Date.now();
  const schema = getComparisonSchema(type);
  if (!schema) throw new Error(`Unknown comparison type: ${type}`);

  // 1. Verify both documents
  const [docA, docB] = await Promise.all([
    verifyDocument(userId, docIdA),
    verifyDocument(userId, docIdB),
  ]);

  if (docIdA === docIdB) throw new Error('Cannot compare a document with itself');

  // 2. Retrieve from each document independently
  const [chunksA, chunksB] = await Promise.all([
    retrieveChunks(userId, docIdA, schema.retrievalQuery),
    retrieveChunks(userId, docIdB, schema.retrievalQuery),
  ]);

  if (chunksA.length === 0 && chunksB.length === 0) {
    throw new Error('No relevant content found in either document for comparison');
  }

  // 3. Build context
  const contextA = chunksA.map((c, i) => `[A${i + 1}] ${c.content}`).join('\n\n');
  const contextB = chunksB.map((c, i) => `[B${i + 1}] ${c.content}`).join('\n\n');

  const categoryList = schema.categories.map(c => `  - ${c}`).join('\n');

  // 4. LLM prompt
  const systemPrompt = `You are a precise document comparison assistant.

Your task: Compare two documents and produce a structured comparison.

Rules:
- Use ONLY the provided document context for each document.
- If information is not available for a category, return null.
- Do NOT invent, infer, or guess missing values.
- Return ONLY a valid JSON object — no markdown, no explanation, no code fences.
- Keep Document A and Document B clearly separate.
- A "winner" field should be "A", "B", "tie", or null (if cannot determine).
- The "recommendation" must be based only on retrieved evidence.`;

  const userPrompt = `Compare these two documents.

DOCUMENT A: ${docA.filename}
--- CONTEXT A ---
${contextA || '(no relevant content found)'}
--- END A ---

DOCUMENT B: ${docB.filename}
--- CONTEXT B ---
${contextB || '(no relevant content found)'}
--- END B ---

Categories to compare:
${categoryList}

Return a JSON object:
{
  "comparison": [
    {
      "category": "Category Name",
      "documentA": "value or null",
      "documentB": "value or null",
      "winner": "A" | "B" | "tie" | null
    }
  ],
  "recommendation": "Brief recommendation based on evidence, or null if insufficient data"
}`;

  // 5. Call LLM
  let llmResponse;
  try {
    llmResponse = await chatCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ], { temperature: 0.1, maxTokens: 2048 });
  } catch (err) {
    throw new Error(`LLM comparison failed: ${err.message}`);
  }

  // 6. Parse JSON
  let parsed;
  try {
    const cleaned = llmResponse.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('LLM returned invalid JSON. Please try again.');
  }

  // 7. Validate
  const result = validateComparison(parsed, schema);

  // 8. Build sources
  const sourcesA = chunksA.map(c => ({
    chunk_id: c.chunk_id,
    content: c.content.substring(0, 200) + (c.content.length > 200 ? '...' : ''),
    similarity: Math.round(c.similarity * 1000) / 1000,
    page_number: c.page_number,
  }));
  const sourcesB = chunksB.map(c => ({
    chunk_id: c.chunk_id,
    content: c.content.substring(0, 200) + (c.content.length > 200 ? '...' : ''),
    similarity: Math.round(c.similarity * 1000) / 1000,
    page_number: c.page_number,
  }));

  console.log(`[Comparison] ${type}: ${docA.filename} vs ${docB.filename} — ${Date.now() - t0}ms`);

  return {
    data: result,
    sources: { A: sourcesA, B: sourcesB },
    documentA: { id: docA.id, filename: docA.filename },
    documentB: { id: docB.id, filename: docB.filename },
  };
}

async function verifyDocument(userId, docId) {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(docId)) throw new Error('Invalid document ID');

  const { data: doc, error } = await supabase
    .from('documents')
    .select('id, filename, status')
    .eq('id', docId)
    .eq('user_id', userId)
    .single();

  if (error || !doc) throw new Error('Document not found or access denied');
  if (doc.status !== 'ready') throw new Error(`Document "${doc.filename}" is not ready (status: ${doc.status})`);
  return doc;
}

async function retrieveChunks(userId, docId, query) {
  const [embedding] = await generateEmbeddings([query]);
  const { data: chunks } = await supabase.rpc('match_document_chunks', {
    query_embedding: embedding,
    match_user_id: userId,
    match_document_id: docId,
    match_count: RETRIEVAL_COUNT,
  });
  return (chunks || []).filter(c => c.similarity >= 0.15);
}

function validateComparison(raw, schema) {
  const result = { comparison: [], recommendation: null };

  if (Array.isArray(raw.comparison)) {
    result.comparison = raw.comparison.map(row => ({
      category: typeof row.category === 'string' ? row.category.trim() : 'Unknown',
      documentA: row.documentA ?? null,
      documentB: row.documentB ?? null,
      winner: ['A', 'B', 'tie', null].includes(row.winner) ? row.winner : null,
    }));
  }

  // Ensure all schema categories are present
  for (const cat of schema.categories) {
    if (!result.comparison.find(r => r.category === cat)) {
      result.comparison.push({ category: cat, documentA: null, documentB: null, winner: null });
    }
  }

  result.recommendation = typeof raw.recommendation === 'string' ? raw.recommendation.trim() : null;

  return result;
}
