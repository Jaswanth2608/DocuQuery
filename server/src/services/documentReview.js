/**
 * Document Review Service
 *
 * Flow:
 *   Document → criteria-aware retrieval → BGE embedding → pgvector
 *   → grounded context → Groq LLM → structured review → validate → store
 */

import supabase from '../config/supabase.js';
import { generateEmbeddings } from './embeddings.js';
import { chatCompletion } from './llm.js';
import { getReviewSchema } from './reviewSchemas.js';

const RETRIEVAL_COUNT = 6;

/**
 * Run a review on a document.
 */
export async function reviewDocument(userId, docId, type) {
  const t0 = Date.now();
  const schema = getReviewSchema(type);
  if (!schema) throw new Error(`Unknown review type: ${type}`);

  // 1. Verify document
  const doc = await verifyDocument(userId, docId);

  // 2. Retrieve relevant chunks using multiple queries for broader coverage
  const chunks = await retrieveChunks(userId, docId, schema);

  if (chunks.length === 0) {
    throw new Error('No relevant content found in this document for review');
  }

  // 3. Build context
  const context = chunks.map((c, i) => `[Source ${i + 1}] ${c.content}`).join('\n\n');

  // 4. Build criteria list for prompt
  const criteriaList = schema.criteria.map(c => `  - ${c}`).join('\n');

  // 5. LLM prompt
  const systemPrompt = `You are a precise document review assistant.

Your task: Review a document against predefined criteria and produce a structured review.

Rules:
- Use ONLY the provided document context.
- If evidence for a criterion is absent, mark status as "missing".
- If evidence raises concerns, mark status as "concern".
- If evidence satisfies the criterion, mark status as "pass".
- Do NOT invent, infer, or guess missing values.
- Do NOT provide legal advice. State that this is informational only.
- Return ONLY a valid JSON object — no markdown, no explanation, no code fences.
- Each finding must reference a source number (e.g., "Source 3") if applicable.
- Warnings must be supported by document evidence.
- Missing information must be genuinely absent from the context.`;

  const disclaimers = type === 'contract'
    ? '\nIMPORTANT: This is a document review tool, not legal advice. Do not interpret law or make legal conclusions. Only identify information, omissions, or notable language present in the supplied document.'
    : '';

  const userPrompt = `Review this document: "${doc.filename}"

--- DOCUMENT CONTEXT ---
${context}
--- END CONTEXT ---

Criteria to evaluate:
${criteriaList}
${disclaimers}

Return a JSON object:
{
  "reviewType": "${type}",
  "riskLevel": "low" | "medium" | "high",
  "findings": [
    {
      "criterion": "Criterion name",
      "status": "pass" | "concern" | "missing",
      "finding": "Description of what was found or why it is missing",
      "source": "Source N" or null
    }
  ],
  "warnings": [
    "Warning text supported by evidence"
  ],
  "missingInformation": [
    "Information that should be present but was not found"
  ],
  "recommendation": "Brief recommendation based on evidence"
}`;

  // 6. Call LLM
  let llmResponse;
  try {
    llmResponse = await chatCompletion([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ], { temperature: 0.1, maxTokens: 2048 });
  } catch (err) {
    throw new Error(`LLM review failed: ${err.message}`);
  }

  // 7. Parse JSON
  let parsed;
  try {
    const cleaned = llmResponse.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('LLM returned invalid JSON. Please try again.');
  }

  // 8. Validate & normalize
  const result = validateReview(parsed, schema);

  // 9. Build sources
  const sources = chunks.map(c => ({
    chunk_id: c.chunk_id,
    content: c.content.substring(0, 200) + (c.content.length > 200 ? '...' : ''),
    similarity: Math.round(c.similarity * 1000) / 1000,
    page_number: c.page_number,
  }));

  console.log(`[Review] ${type} on "${doc.filename}" — ${Date.now() - t0}ms`);

  return { result, sources, document: { id: doc.id, filename: doc.filename } };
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

async function retrieveChunks(userId, docId, schema) {
  // Use multiple queries to get broader coverage of the document
  const queries = [
    schema.retrievalQuery,
    ...schema.criteria.slice(0, 3).map(c => c.toLowerCase()),
  ];

  const allChunks = new Map();

  for (const query of queries) {
    try {
      const [embedding] = await generateEmbeddings([query]);
      const { data: chunks } = await supabase.rpc('match_document_chunks', {
        query_embedding: embedding,
        match_user_id: userId,
        match_document_id: docId,
        match_count: RETRIEVAL_COUNT,
      });

      for (const c of (chunks || [])) {
        if (c.similarity >= 0.15 && !allChunks.has(c.chunk_id)) {
          allChunks.set(c.chunk_id, c);
        }
      }
    } catch (err) {
      console.error('[Review] Retrieval query failed:', query, err.message);
    }
  }

  // Sort by similarity and limit
  return [...allChunks.values()]
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, RETRIEVAL_COUNT * 2);
}

function validateReview(raw, schema) {
  const VALID_RISK = ['low', 'medium', 'high'];
  const VALID_STATUS = ['pass', 'concern', 'missing'];

  const riskLevel = VALID_RISK.includes(raw.riskLevel) ? raw.riskLevel : 'medium';

  let findings = [];
  if (Array.isArray(raw.findings)) {
    findings = raw.findings.map(f => ({
      criterion: typeof f.criterion === 'string' ? f.criterion.trim() : 'Unknown',
      status: VALID_STATUS.includes(f.status) ? f.status : 'missing',
      finding: typeof f.finding === 'string' ? f.finding.trim() : '',
      source: typeof f.source === 'string' ? f.source.trim() : null,
    }));
  }

  // Ensure all criteria are present
  for (const criterion of schema.criteria) {
    if (!findings.find(f => f.criterion === criterion)) {
      findings.push({ criterion, status: 'missing', finding: 'Not evaluated', source: null });
    }
  }

  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter(w => typeof w === 'string' && w.trim()).map(w => w.trim())
    : [];

  const missingInformation = Array.isArray(raw.missingInformation)
    ? raw.missingInformation.filter(m => typeof m === 'string' && m.trim()).map(m => m.trim())
    : [];

  const recommendation = typeof raw.recommendation === 'string' ? raw.recommendation.trim() : '';

  return { reviewType: schema.type, riskLevel, findings, warnings, missingInformation, recommendation };
}
