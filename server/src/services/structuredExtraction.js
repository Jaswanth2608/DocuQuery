/**
 * Structured Extraction Service
 *
 * Flow:
 *   Document → Retrieve relevant chunks → Build extraction prompt
 *   → LLM generates JSON → Validate & normalize → Return result
 */

import supabase from '../config/supabase.js';
import { generateEmbeddings } from './embeddings.js';
import { chatCompletion } from './llm.js';
import { getSchema } from './extractionSchemas.js';

const RETRIEVAL_COUNT = 8;

/**
 * Extract structured information from a document.
 *
 * @param {string} userId     — authenticated user ID
 * @param {string} documentId — target document
 * @param {string} type       — extraction type (e.g., 'invoice', 'general')
 * @returns {{ data: object, sources: Array }}
 */
export async function extractStructured(userId, documentId, type) {
  const t0 = Date.now();

  // 1. Validate schema
  const schema = getSchema(type);
  if (!schema) {
    throw new Error(`Unknown extraction type: ${type}`);
  }

  // 2. Verify document ownership + readiness
  const { data: doc, error: docErr } = await supabase
    .from('documents')
    .select('id, filename, status')
    .eq('id', documentId)
    .eq('user_id', userId)
    .single();

  if (docErr || !doc) throw new Error('Document not found or access denied');
  if (doc.status !== 'ready') throw new Error(`Document is not ready (status: ${doc.status})`);

  // 3. Retrieve relevant chunks via embedding search
  let queryEmbedding;
  try {
    [queryEmbedding] = await generateEmbeddings([schema.retrievalQuery]);
  } catch (err) {
    throw new Error(`Failed to generate extraction query: ${err.message}`);
  }

  const { data: chunks, error: searchErr } = await supabase.rpc('match_document_chunks', {
    query_embedding: queryEmbedding,
    match_user_id: userId,
    match_document_id: documentId,
    match_count: RETRIEVAL_COUNT,
  });

  if (searchErr) throw new Error(`Vector search failed: ${searchErr.message}`);

  const relevantChunks = (chunks || []).filter(c => c.similarity >= 0.15);

  if (relevantChunks.length === 0) {
    throw new Error('No relevant content found in this document for extraction');
  }

  // 4. Build context
  const context = relevantChunks.map((c, i) => `[Chunk ${i + 1}]\n${c.content}`).join('\n\n---\n\n');

  // 5. Build field descriptions for the prompt
  const fieldDescriptions = schema.fields.map(f =>
    `  - "${f.name}" (${f.type}): ${f.description}`
  ).join('\n');

  // 6. Build extraction prompt
  const systemPrompt = `You are a precise document information extraction assistant.

Your task: Extract structured information from the provided document context.

Rules:
- Extract values ONLY from the provided context.
- If a value is not present in the context, set it to null.
- Do NOT invent, infer, or guess missing values.
- Return ONLY a valid JSON object.
- No markdown, no explanation, no code fences — just the raw JSON object.
- For number fields, use actual numbers (not strings).
- For string fields, use trimmed strings (not numbers unless appropriate).`;

  const fieldSpec = schema.fields.map(f => `"${f.name}": ${f.type === 'number' ? 'number or null' : 'string or null'}`).join(',\n  ');

  const userPrompt = `Document: ${doc.filename}

--- DOCUMENT CONTEXT ---
${context}
--- END CONTEXT ---

Extract the following fields from this document:

${fieldDescriptions}

Return a JSON object with exactly these fields:
{
  ${fieldSpec}
}

If a field cannot be found, use null. Return ONLY the JSON object.`;

  // 7. Call LLM
  let llmResponse;
  try {
    llmResponse = await chatCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ], { temperature: 0.1, maxTokens: 1024 });
  } catch (err) {
    throw new Error(`LLM extraction failed: ${err.message}`);
  }

  // 8. Parse JSON
  let parsed;
  try {
    // Strip markdown code fences if present
    const cleaned = llmResponse.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('LLM returned invalid JSON. Please try again.');
  }

  // 9. Validate & normalize
  const result = validateAndNormalize(parsed, schema);

  console.log(`[Extraction] ${type} for ${doc.filename}: ${Date.now() - t0}ms`);

  // 10. Build sources
  const sources = relevantChunks.map(c => ({
    chunk_id: c.chunk_id,
    content: c.content.substring(0, 200) + (c.content.length > 200 ? '...' : ''),
    similarity: Math.round(c.similarity * 1000) / 1000,
    page_number: c.page_number,
  }));

  return { data: result, sources };
}

/**
 * Validate and normalize LLM output against a schema.
 */
function validateAndNormalize(raw, schema) {
  const result = {};

  for (const field of schema.fields) {
    const value = raw[field.name];

    if (value === undefined || value === null) {
      result[field.name] = null;
      continue;
    }

    if (field.type === 'number') {
      if (typeof value === 'number' && !isNaN(value)) {
        result[field.name] = value;
      } else if (typeof value === 'string' && value.trim() !== '') {
        // Try to parse numeric strings
        const num = Number(value.replace(/[^0-9.\-]/g, ''));
        result[field.name] = isNaN(num) ? null : num;
      } else {
        result[field.name] = null;
      }
    } else {
      // string type
      if (typeof value === 'string') {
        const trimmed = value.trim();
        result[field.name] = trimmed || null;
      } else if (typeof value === 'number') {
        result[field.name] = String(value);
      } else {
        result[field.name] = null;
      }
    }
  }

  return result;
}
