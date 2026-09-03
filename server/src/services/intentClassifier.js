/**
 * Intent Classifier — Lightweight intent detection for Ask AI.
 *
 * Classifies user questions into three categories:
 *   METADATA       — questions about document counts, lists, status
 *   DOCUMENT_SEARCH — questions identifying specific documents by name/topic
 *   CONTENT_RAG    — questions about document content (default)
 *
 * Uses deterministic keyword/pattern matching — no LLM call needed.
 */

import supabase from '../config/supabase.js';

/**
 * Intent types
 */
export const INTENT = {
  METADATA: 'METADATA',
  DOCUMENT_SEARCH: 'DOCUMENT_SEARCH',
  CONTENT_RAG: 'CONTENT_RAG',
};

// ── Patterns for METADATA questions ──────────────────────────────
// These ask about document counts, lists, status — no content retrieval needed.
const METADATA_PATTERNS = [
  // Count patterns
  /\bhow\s+many\s+(documents?|files?|pdfs?|docs?|docx|uploads?)/i,
  /\bnumber\s+of\s+(documents?|files?|pdfs?)/i,
  /\bcount\s+(of\s+)?(documents?|files?|pdfs?)/i,
  /\btotal\s+(documents?|files?|pdfs?)/i,

  // List patterns — flexible: 'list my documents', 'list all my documents', 'show documents', etc.
  /\b(list|show)\s+.*(documents?|files?|pdfs?|uploads?)/i,
  /\bwhat\s+(documents?|files?)\s+do\s+i\s+have/i,
  /\bwhich\s+(documents?|files?|pdfs?)\s+(do\s+i\s+have|have\s+i|are\s+there)/i,
  // 'my documents' as standalone question (not with content keywords — handled above)
  /^\s*my\s+(documents?|files?|pdfs?)\s*[?.]?\s*$/i,

  // Status patterns
  /\b(ready|processed|processing|uploaded|failed)\s+(documents?|files?)/i,
  /\bhow\s+many\s+(ready|processed|processing|uploaded|failed)/i,
  /\bwhich\s+(documents?|files?)\s+.*(ready|processing|failed|uploaded)\b/i,
  /\b(status|status)\s+(of\s+)?(my|all|the)\s+(documents?|files?)/i,

  // Type count patterns
  /\bhow\s+many\s+(pdf|pdfs|docx|docx\s+files?|word)/i,
  /\b(number|count)\s+of\s+(pdf|pdfs|docx)/i,
];

// ── Patterns for DOCUMENT_SEARCH questions ───────────────────────
// These identify specific documents by name or topic.
const DOCUMENT_SEARCH_PATTERNS = [
  // "which document/file/pdf"
  /\bwhich\s+(document|file|pdf|docx|doc|upload)/i,
  /\bfind\s+(my|the|a)\s+/i,
  /\blocate\s+(my|the|a)\s+/i,
  /\bsearch\s+(for\s+)?(my|the|a)\s+/i,

  // "related to" / "contains" / "about"
  /\b(document|file|pdf)\s+(related\s+to|about|containing|with)/i,
  /\b(related|about)\s+to\s+/i,
  /\bcontains?\s+/i,
  /\bwhat\s+(document|file|pdf)\s+/i,

  // Filename-like queries (contain .pdf, .docx, etc.)
  /\w+\.(pdf|docx|doc)\b/i,

  // "the [topic] document/pdf/file"
  /\bthe\s+\w+\s+(document|file|pdf|docx)/i,
];

/**
 * Classify a user question into an intent type.
 *
 * @param {string} question — the user's question
 * @returns {string} one of INTENT.METADATA, INTENT.DOCUMENT_SEARCH, or INTENT.CONTENT_RAG
 */
export function classifyIntent(question) {
  const q = question.trim();
  const ql = q.toLowerCase();

  // ── 1. Check for content-specific keywords first ──────────────
  // If the question asks about document content (say, about, trend, etc.),
  // it's CONTENT_RAG regardless of other pattern matches.
  const CONTENT_KEYWORDS = [
    '\bwhat\b.*\b(say|says|mention|talk|talks|cover|covers|contain|contains|include|includes)\b',
    '\bwhat\b.*\b(trend|analysis|finding|findings|detail|details|information|summary|summarize|explain|describe)\b',
    '\bwhat\b.*\b(depreciation|payment|price|cost|total|amount|warranty|contract|invoice|terms|clause|obligation)\b',
    '\bexplain\b',
    '\bsummarize\b',
    '\bdescribe\b',
    '\bwhat\s+does\b',
    '\bwhat\s+is\b.*\b(in|from|of|in\s+my)\b',
    '\bhow\s+(much|long|old|big|many\s+pages?)\b.*\b(document|file|pdf|docx)\b',
    '\bfind\b.*\b(mention|reference|reference|reference)\b',
    '\bmention\b',
  ];

  for (const pattern of CONTENT_KEYWORDS) {
    if (new RegExp(pattern, 'i').test(q)) {
      // But check it's not purely a metadata list/count question
      const isPureMetadata = /\bhow\s+many\b/.test(ql) || /\blist\b/.test(ql) || /\bwhat\s+(documents?|files?)\s+do\s+i\s+have\b/.test(ql) || /\bshow\b/.test(ql);
      if (!isPureMetadata) return INTENT.CONTENT_RAG;
    }
  }

  // ── 2. Check METADATA patterns ────────────────────────────────
  for (const pattern of METADATA_PATTERNS) {
    if (pattern.test(q)) return INTENT.METADATA;
  }

  // ── 3. Check DOCUMENT_SEARCH patterns ─────────────────────────
  for (const pattern of DOCUMENT_SEARCH_PATTERNS) {
    if (pattern.test(q)) return INTENT.DOCUMENT_SEARCH;
  }

  // ── 4. Default: content retrieval via RAG ────────────────────
  return INTENT.CONTENT_RAG;
}

/**
 * Answer a METADATA question using the user's document data.
 * Returns a direct answer without LLM or vector retrieval.
 *
 * @param {string} userId — authenticated user ID
 * @param {string} question — user's question
 * @returns {{ answer: string, sources: Array, timings: object }}
 */
export async function answerMetadataQuestion(userId, question) {
  const t0 = Date.now();

  // Fetch all user documents
  const { data: docs, error } = await supabase
    .from('documents')
    .select('id, filename, status, file_type, metadata, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw new Error('Failed to fetch documents');

  const documents = docs || [];
  const q = question.toLowerCase();

  // ── Count questions ──────────────────────────────────────────
  if (/\bhow\s+many\b/.test(q) || /\bnumber\s+of\b/.test(q) || /\bcount\b/.test(q) || /\btotal\b/.test(q)) {
    // Filter by type
    if (/\bpdfs?\b/.test(q)) {
      const pdfs = documents.filter(d => (d.file_type || '').includes('pdf') || (d.filename || '').toLowerCase().endsWith('.pdf'));
      return {
        answer: pdfs.length === 1
          ? 'You have 1 PDF document.'
          : `You have ${pdfs.length} PDF document${pdfs.length !== 1 ? 's' : ''}.`,
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }
    if (/\bdocx?\b/.test(q) || /\bword\b/.test(q)) {
      const docx = documents.filter(d => (d.file_type || '').includes('wordprocessingml') || (d.filename || '').toLowerCase().endsWith('.docx'));
      return {
        answer: docx.length === 1
          ? 'You have 1 DOCX document.'
          : `You have ${docx.length} DOCX document${docx.length !== 1 ? 's' : ''}.`,
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }

    // Filter by status
    if (/\bready\b/.test(q)) {
      const ready = documents.filter(d => d.status === 'ready');
      return {
        answer: ready.length === 1
          ? 'You have 1 ready document.'
          : `You have ${ready.length} ready document${ready.length !== 1 ? 's' : ''}.`,
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }
    if (/\bprocessing\b/.test(q)) {
      const processing = documents.filter(d => d.status === 'processing');
      if (processing.length === 0) {
        return { answer: 'You have no documents currently processing.', sources: [], timings: { total_ms: Date.now() - t0 } };
      }
      return {
        answer: processing.length === 1
          ? `You have 1 document still processing: ${processing[0].filename}.`
          : `You have ${processing.length} documents still processing.`,
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }
    if (/\bfailed\b/.test(q)) {
      const failed = documents.filter(d => d.status === 'failed');
      if (failed.length === 0) {
        return { answer: 'You have no failed documents.', sources: [], timings: { total_ms: Date.now() - t0 } };
      }
      return {
        answer: failed.length === 1
          ? `You have 1 failed document: ${failed[0].filename}.`
          : `You have ${failed.length} failed documents.`,
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }

    // General document count
    return {
      answer: documents.length === 1
        ? 'You have 1 document.'
        : `You have ${documents.length} document${documents.length !== 1 ? 's' : ''}.`,
      sources: [],
      timings: { total_ms: Date.now() - t0 },
    };
  }

  // ── Status-specific listing ──────────────────────────────────
  if (/\bwhich\s+.+\s+(are|is)\s+.+\b(ready|processing|failed|uploaded)\b/.test(q) || /\blist\s+.+\s+(ready|processing|failed)\b/.test(q)) {
    let statusFilter = 'ready';
    if (/\bprocessing\b/.test(q)) statusFilter = 'processing';
    else if (/\bfailed\b/.test(q)) statusFilter = 'failed';
    else if (/\buploaded\b/.test(q)) statusFilter = 'uploaded';

    const filtered = documents.filter(d => d.status === statusFilter);
    if (filtered.length === 0) {
      return { answer: `You have no ${statusFilter} documents.`, sources: [], timings: { total_ms: Date.now() - t0 } };
    }
    const list = filtered.map((d, i) => `${i + 1}. ${d.filename}`).join('\n');
    return {
      answer: `Your ${statusFilter} documents:\n\n${list}`,
      sources: [],
      timings: { total_ms: Date.now() - t0 },
    };
  }

  // ── List all documents ───────────────────────────────────────
  if (/\b(list|show|what)\b/.test(q) || /\bmy\s+documents?\b/.test(q) || /\bdocuments?\s+do\s+i\s+have\b/.test(q)) {
    if (documents.length === 0) {
      return {
        answer: "You don't have any documents yet. Upload a PDF or DOCX to get started.",
        sources: [],
        timings: { total_ms: Date.now() - t0 },
      };
    }
    const list = documents.map((d, i) => {
      const status = d.status === 'ready' ? '✅' : d.status === 'processing' ? '⏳' : d.status === 'failed' ? '❌' : '📤';
      return `${i + 1}. ${status} ${d.filename}`;
    }).join('\n');
    return {
      answer: `You have ${documents.length} document${documents.length !== 1 ? 's' : ''}:\n\n${list}`,
      sources: [],
      timings: { total_ms: Date.now() - t0 },
    };
  }

  // Fallback — should not reach here if patterns are correct
  return {
    answer: `You have ${documents.length} document${documents.length !== 1 ? 's' : ''}.`,
    sources: [],
    timings: { total_ms: Date.now() - t0 },
  };
}

/**
 * Answer a DOCUMENT_SEARCH question — identify documents by name/topic.
 * First tries filename matching, then falls back to content search.
 *
 * @param {string} userId — authenticated user ID
 * @param {string} question — user's question
 * @returns {{ answer: string, sources: Array, timings: object, useRAG: boolean }}
 */
export async function answerDocumentSearchQuestion(userId, question) {
  const t0 = Date.now();

  // Fetch all user documents
  const { data: docs, error } = await supabase
    .from('documents')
    .select('id, filename, status, file_type, metadata')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw new Error('Failed to fetch documents');

  const documents = docs || [];
  const q = question.toLowerCase();

  // ── Extract potential document names from the question ────────
  // Remove common question words to extract the "search term"
  const searchTerms = q
    .replace(/\b(which|what|where|find|locate|search|for|is|the|my|a|an|do|i|have|related|to|contains?|about|document|file|pdf|docx|doc|upload|called|named|is\s+there)\b/gi, ' ')
    .replace(/[?.!,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .filter(w => w.length >= 2);

  // Also extract explicit filenames from the question
  const fileMatches = question.match(/\b[\w.-]+\.(pdf|docx|doc)\b/gi) || [];

  // ── Score documents by filename/content match ────────────────
  const scored = documents.map(doc => {
    const fname = (doc.filename || '').toLowerCase();
    const fnameNoExt = fname.replace(/\.\w+$/, '');
    let score = 0;
    let matchType = '';

    // Direct filename match (highest priority)
    for (const fm of fileMatches) {
      if (fname.includes(fm.toLowerCase())) {
        score = 100;
        matchType = 'exact_filename';
      }
    }

    // Filename contains search terms
    if (score < 100) {
      const matchedTerms = searchTerms.filter(t => fname.includes(t) || fnameNoExt.includes(t));
      if (matchedTerms.length > 0) {
        score = matchedTerms.length * 20 + (matchedTerms.length / searchTerms.length) * 30;
        matchType = 'filename_match';
      }
    }

    // Content-based search (fallback) — only for ready documents
    // This is a quick ILIKE on filename for "related to" queries
    if (score === 0 && /\b(related|about|contains)\b/.test(q)) {
      const matchedTerms = searchTerms.filter(t => fname.includes(t));
      if (matchedTerms.length > 0) {
        score = matchedTerms.length * 10;
        matchType = 'topic_match';
      }
    }

    return { doc, score, matchType };
  }).filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score);

  // ── Return results ──────────────────────────────────────────
  if (scored.length === 0) {
    // No filename matches found — fall back to RAG content search
    return {
      answer: null, // signal to caller to use RAG
      sources: [],
      timings: { total_ms: Date.now() - t0 },
      useRAG: true,
    };
  }

  // Single strong match
  if (scored.length === 1 || scored[0].score >= 80) {
    const best = scored[0];
    return {
      answer: `Your document is \`${best.doc.filename}\`.`,
      sources: [{
        document_id: best.doc.id,
        filename: best.doc.filename,
        status: best.doc.status,
      }],
      timings: { total_ms: Date.now() - t0 },
      useRAG: false,
    };
  }

  // Multiple matches
  const topScored = scored.slice(0, 5);
  if (topScored.length > 1) {
    const list = topScored.map((s, i) => `${i + 1}. \`${s.doc.filename}\``).join('\n');
    return {
      answer: `I found ${topScored.length} possible matches:\n\n${list}`,
      sources: topScored.map(s => ({
        document_id: s.doc.id,
        filename: s.doc.filename,
        status: s.doc.status,
      })),
      timings: { total_ms: Date.now() - t0 },
      useRAG: false,
    };
  }

  // Fallback to RAG
  return {
    answer: null,
    sources: [],
    timings: { total_ms: Date.now() - t0 },
    useRAG: true,
  };
}
