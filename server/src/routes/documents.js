import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import rateLimit from 'express-rate-limit';
import authMiddleware from '../middleware/auth.js';
import supabase from '../config/supabase.js';
import { extractText } from '../services/extraction.js';
import { chunkText } from '../services/chunking.js';
import { generateEmbeddings } from '../services/embeddings.js';
import { extractStructured } from '../services/structuredExtraction.js';
import { listExtractionTypes } from '../services/extractionSchemas.js';
import { compareDocuments } from '../services/documentComparison.js';
import { listComparisonTypes } from '../services/comparisonSchemas.js';
import { reviewDocument } from '../services/documentReview.js';
import { listReviewTypes } from '../services/reviewSchemas.js';

const router = Router();
router.use(authMiddleware);

// Rate limit for expensive endpoints (extract, compare, review)
const expensiveOpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests for this operation. Please wait.' },
});

// Processing timeout: 5 minutes max per document
const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000;

// ── Full processing pipeline: extract → chunk → embed ─────────────
async function processDocument(documentId, fileType, buffer) {
  const t0 = Date.now();
  let t;

  // 1. Extract text (returns { text, pages? } for PDFs)
  t = Date.now();
  const extraction = await extractText(buffer, fileType);
  const text = extraction.text;
  const pages = extraction.pages; // per-page data for PDFs, undefined for DOCX
  const extractionMs = Date.now() - t;
  console.log(`[Processing] Extraction: ${extractionMs}ms (${text.length} chars, ${pages ? pages.length + ' pages' : 'no page data'})`);

  // 2. Save extracted_text to the document BEFORE chunking
  t = Date.now();
  const { error: textUpdateErr } = await supabase
    .from('documents')
    .update({ extracted_text: text })
    .eq('id', documentId);
  if (textUpdateErr) {
    console.error('[Processing] Failed to save extracted_text:', textUpdateErr);
    throw new Error(`Failed to save extracted text: ${textUpdateErr.message}`);
  }
  console.log(`[Processing] Save extracted_text: ${Date.now() - t}ms`);

  // 3. Chunk (with page awareness for PDFs)
  t = Date.now();
  const chunks = chunkText(text, documentId, pages);
  console.log(`[Processing] Chunking: ${Date.now() - t}ms (${chunks.length} chunks, ${chunks.filter(c => c.page_number).length} with page numbers)`);
  if (chunks.length === 0) throw new Error('No chunks generated from document');

  // 4. Generate embeddings (batched)
  t = Date.now();
  const embeddings = await generateEmbeddings(chunks.map((c) => c.content));
  console.log(`[Processing] BGE embeddings: ${Date.now() - t}ms`);

  // 5. Bulk insert chunks + embeddings
  t = Date.now();
  const rows = chunks.map((chunk, i) => ({
    ...chunk,
    embedding: JSON.stringify(embeddings[i]),
  }));
  const { error: insertError } = await supabase.from('document_chunks').insert(rows);
  if (insertError) throw new Error(`Failed to store chunks: ${insertError.message}`);
  console.log(`[Processing] Database insert: ${Date.now() - t}ms`);

  // 6. Mark as ready — extracted_text is already saved
  const { error: readyErr } = await supabase
    .from('documents')
    .update({ status: 'ready', metadata: { chunk_count: chunks.length } })
    .eq('id', documentId);
  if (readyErr) throw new Error(`Failed to mark document ready: ${readyErr.message}`);

  console.log(`[Processing] Total: ${Date.now() - t0}ms`);
}

// Wraps processDocument with a timeout so documents never stay stuck at 'processing'
function runProcessDocument(documentId, fileType, buffer) {
  return Promise.race([
    processDocument(documentId, fileType, buffer),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Processing timed out after ${PROCESSING_TIMEOUT_MS / 1000}s`)), PROCESSING_TIMEOUT_MS)
    ),
  ]);
}

// Multer: temp storage, 20MB limit
const upload = multer({
  dest: join(tmpdir(), 'docuquery-uploads'),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only PDF and DOCX files are supported'));
  },
});

function getFileType(file) {
  if (file.mimetype === 'application/pdf') return 'pdf';
  if (
    file.mimetype ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )
    return 'docx';
  return null;
}

// ════════════════════════════════════════════════════════════════════
// ROUTE ORDERING: static paths FIRST, then /:id parametric routes
// ════════════════════════════════════════════════════════════════════

// ── Upload ─────────────────────────────────────────────────────────
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });

  const userId = req.user.id;
  const documentId = randomUUID();
  const fileType = getFileType(req.file);
  const storagePath = `${userId}/${documentId}/${req.file.originalname}`;

  // 1. Read file into buffer and clean up temp file immediately
  const fileBuffer = await import('node:fs/promises').then((fs) =>
    fs.readFile(req.file.path)
  );
  await unlink(req.file.path).catch(() => {});

  // 2. Upload to Supabase Storage
  const { error: storageError } = await supabase.storage
    .from('documents')
    .upload(storagePath, fileBuffer, {
      contentType: req.file.mimetype,
      upsert: false,
    });

  if (storageError) {
    console.error('Storage upload error:', storageError);
    return res.status(500).json({ error: 'Failed to store file' });
  }

  // 3. Create document record with status 'processing'
  const { data: doc, error: dbError } = await supabase
    .from('documents')
    .insert({
      id: documentId,
      user_id: userId,
      filename: req.file.originalname,
      file_path: storagePath,
      file_type: fileType,
      file_size: req.file.size,
      status: 'processing',
    })
    .select()
    .single();

  if (dbError) {
    console.error('\n=== DOCUMENT INSERT FAILED ===');
    console.error('Error code:', dbError.code);
    console.error('Error message:', dbError.message);
    console.error('Error details:', dbError.details);
    console.error('Error hint:', dbError.hint);
    console.error('User ID:', userId);
    console.error('================================\n');
    return res.status(500).json({ error: 'Failed to save document metadata', details: dbError.message });
  }

  // 4. Process: extract → chunk → embed (async, uses buffer)
  runProcessDocument(documentId, fileType, fileBuffer).catch(async (err) => {
    console.error(`[Processing] FAILED for ${documentId}:`, err.message);
    // Best-effort: mark document as failed so it doesn't stay stuck in 'processing'
    try {
      await supabase
        .from('documents')
        .update({
          status: 'failed',
          metadata: {
            error: err.message?.substring(0, 500) || 'Processing failed',
            failed_at: new Date().toISOString(),
          },
        })
        .eq('id', documentId)
        .eq('status', 'processing'); // only update if still processing
    } catch (updateErr) {
      console.error(`[Processing] Failed to mark document as failed:`, updateErr.message);
    }
  });

  res.status(201).json({ document: doc });
});

// ── List documents ─────────────────────────────────────────────────
router.get('/', async (req, res) => {
  // Safety: detect documents stuck in 'processing' for too long (>5 min) and mark as failed
  const stuckThreshold = new Date(Date.now() - PROCESSING_TIMEOUT_MS).toISOString();
  await supabase
    .from('documents')
    .update({
      status: 'failed',
      metadata: { error: 'Processing timed out. Please re-upload the document.', failed_at: new Date().toISOString() },
    })
    .eq('user_id', req.user.id)
    .eq('status', 'processing')
    .lt('created_at', stuckThreshold);

  const { data, error } = await supabase
    .from('documents')
    .select('id, filename, file_type, file_size, status, created_at, updated_at')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch documents' });
  res.json({ documents: data });
});

// ── List comparison types ──────────────────────────────────────
router.get('/comparison-types', (req, res) => {
  res.json({ types: listComparisonTypes() });
});

// ── Compare two documents ──────────────────────────────────────
router.post('/compare', expensiveOpLimiter, async (req, res) => {
  const { documentA, documentB, type } = req.body;
  const userId = req.user.id;

  if (!documentA || !documentB) {
    return res.status(400).json({ error: 'Both documentA and documentB are required' });
  }
  if (!type || typeof type !== 'string') {
    return res.status(400).json({ error: 'Comparison type is required' });
  }

  try {
    const result = await compareDocuments(userId, documentA, documentB, type);

    const { data: analysis } = await supabase
      .from('analyses')
      .insert({
        user_id: userId,
        document_ids: [documentA, documentB],
        type: 'comparison',
        result: { comparisonType: type, ...result.data, sources: result.sources, documentA: result.documentA, documentB: result.documentB },
      })
      .select('id, created_at')
      .single();

    res.json({
      comparison: result.data,
      sources: result.sources,
      documentA: result.documentA,
      documentB: result.documentB,
      comparisonType: type,
      id: analysis?.id,
      created_at: analysis?.created_at,
    });
  } catch (err) {
    console.error('[Comparison] Error:', err.message);
    const safeMsg = err.message.includes('not found') || err.message.includes('access denied')
      ? 'Document not found'
      : err.message.includes('not ready')
        ? err.message
        : err.message.includes('itself')
          ? err.message
          : 'An error occurred during comparison';
    res.status(500).json({ error: safeMsg });
  }
});

// ── Get previous comparisons ───────────────────────────────────
router.get('/comparisons', async (req, res) => {
  const { data, error } = await supabase
    .from('analyses')
    .select('id, result, created_at')
    .eq('user_id', req.user.id)
    .eq('type', 'comparison')
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) return res.status(500).json({ error: 'Failed to fetch comparisons' });

  const comparisons = (data || []).map(a => ({
    id: a.id,
    comparisonType: a.result?.comparisonType,
    comparison: a.result?.comparison,
    recommendation: a.result?.recommendation,
    sources: a.result?.sources,
    documentA: a.result?.documentA,
    documentB: a.result?.documentB,
    created_at: a.created_at,
  }));

  res.json({ comparisons });
});

// ── List review types ──────────────────────────────────────────
router.get('/review-types', (req, res) => {
  res.json({ types: listReviewTypes() });
});

// ── List extraction types ────────────────────────────────────────
router.get('/extraction-types', (req, res) => {
  res.json({ types: listExtractionTypes() });
});

// ── Delete extraction ────────────────────────────────────────────
router.delete('/extractions/:extractionId', async (req, res) => {
  const { error } = await supabase
    .from('analyses')
    .delete()
    .eq('id', req.params.extractionId)
    .eq('user_id', req.user.id)
    .eq('type', 'extraction');

  if (error) return res.status(500).json({ error: 'Failed to delete extraction' });
  res.json({ success: true });
});

// ── Semantic Search ───────────────────────────────────────────────
router.post('/search', async (req, res) => {
  const { query, document_id, limit = 5 } = req.body;

  if (!query || typeof query !== 'string' || query.trim().length === 0) {
    return res.status(400).json({ error: 'Query is required' });
  }

  let queryEmbedding;
  try {
    [queryEmbedding] = await generateEmbeddings([query.trim()]);
  } catch (err) {
    console.error('Embedding generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate search embedding' });
  }

  const { data, error } = await supabase.rpc('match_document_chunks', {
    query_embedding: queryEmbedding,
    match_user_id: req.user.id,
    match_document_id: document_id || null,
    match_count: Math.min(limit, 20),
  });

  if (error) {
    console.error('Search query failed:', error);
    return res.status(500).json({ error: 'Search failed' });
  }

  res.json({ results: data || [] });
});

// ════════════════════════════════════════════════════════════════════
// PARAMETRIC ROUTES — must be AFTER all static routes
// ════════════════════════════════════════════════════════════════════

// ── Get single document ────────────────────────────────────────────
router.get('/:id', async (req, res) => {
  const { data, error } = await supabase
    .from('documents')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (error || !data) return res.status(404).json({ error: 'Document not found' });
  res.json({ document: data });
});

// ── Delete document ────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  const { data: doc, error: fetchError } = await supabase
    .from('documents')
    .select('id, file_path')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (fetchError || !doc) return res.status(404).json({ error: 'Document not found' });

  await supabase.storage.from('documents').remove([doc.file_path]);

  const { error: deleteError } = await supabase
    .from('documents')
    .delete()
    .eq('id', doc.id);

  if (deleteError) return res.status(500).json({ error: 'Failed to delete document' });
  res.json({ success: true });
});

// ── Run document review ─────────────────────────────────────────
router.post('/:id/review', expensiveOpLimiter, async (req, res) => {
  const { type } = req.body;
  const userId = req.user.id;
  const documentId = req.params.id;

  if (!type || typeof type !== 'string') {
    return res.status(400).json({ error: 'Review type is required' });
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(documentId)) {
    return res.status(400).json({ error: 'Invalid document ID' });
  }

  try {
    const { result, sources, document } = await reviewDocument(userId, documentId, type);

    const { data: analysis } = await supabase
      .from('analyses')
      .insert({
        user_id: userId,
        document_ids: [documentId],
        type: 'review',
        result: { reviewType: type, ...result, sources },
      })
      .select('id, created_at')
      .single();

    res.json({
      review: result,
      sources,
      document,
      id: analysis?.id,
      created_at: analysis?.created_at,
    });
  } catch (err) {
    console.error('[Review] Error:', err.message);
    const safeMsg = err.message.includes('not found') || err.message.includes('access denied')
      ? 'Document not found'
      : err.message.includes('not ready')
        ? err.message
        : 'An error occurred during review';
    res.status(500).json({ error: safeMsg });
  }
});

// ── Get previous reviews for a document ───────────────────────
router.get('/:id/reviews', async (req, res) => {
  const userId = req.user.id;
  const documentId = req.params.id;

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(documentId)) {
    return res.status(400).json({ error: 'Invalid document ID' });
  }

  const { data, error } = await supabase
    .from('analyses')
    .select('id, result, created_at')
    .eq('user_id', userId)
    .eq('type', 'review')
    .contains('document_ids', [documentId])
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch reviews' });

  const reviews = (data || []).map(a => ({
    id: a.id,
    reviewType: a.result?.reviewType,
    riskLevel: a.result?.riskLevel,
    findingsCount: a.result?.findings?.length || 0,
    review: a.result,
    created_at: a.created_at,
  }));

  res.json({ reviews });
});

// ── Run structured extraction ───────────────────────────────────
router.post('/:id/extract', expensiveOpLimiter, async (req, res) => {
  const { type } = req.body;
  const userId = req.user.id;
  const documentId = req.params.id;

  if (!type || typeof type !== 'string') {
    return res.status(400).json({ error: 'Extraction type is required' });
  }

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(documentId)) {
    return res.status(400).json({ error: 'Invalid document ID' });
  }

  try {
    const { data, sources } = await extractStructured(userId, documentId, type);

    const { data: analysis, error: storeErr } = await supabase
      .from('analyses')
      .insert({
        user_id: userId,
        document_ids: [documentId],
        type: 'extraction',
        result: { extractionType: type, data, sources },
      })
      .select('id, created_at')
      .single();

    if (storeErr) {
      console.error('[Extraction] Failed to store result:', storeErr);
    }

    res.json({
      extraction: data,
      extractionType: type,
      sources,
      id: analysis?.id,
      created_at: analysis?.created_at,
    });
  } catch (err) {
    console.error('[Extraction] Error:', err.message);
    const safeMsg = err.message.includes('not found') || err.message.includes('access denied')
      ? 'Document not found'
      : err.message.includes('not ready')
        ? err.message
        : 'An error occurred during extraction';
    res.status(500).json({ error: safeMsg });
  }
});

// ── Get previous extractions for a document ─────────────────────
router.get('/:id/extractions', async (req, res) => {
  const userId = req.user.id;
  const documentId = req.params.id;

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(documentId)) {
    return res.status(400).json({ error: 'Invalid document ID' });
  }

  const { data, error } = await supabase
    .from('analyses')
    .select('id, type, result, created_at')
    .eq('user_id', userId)
    .eq('type', 'extraction')
    .contains('document_ids', [documentId])
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch extractions' });

  const extractions = (data || []).map(a => ({
    id: a.id,
    extractionType: a.result?.extractionType,
    data: a.result?.data,
    sources: a.result?.sources,
    created_at: a.created_at,
  }));

  res.json({ extractions });
});

// Multer error handler
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE')
      return res.status(413).json({ error: 'File too large. Maximum size is 20MB.' });
    return res.status(400).json({ error: err.message });
  }
  if (err.message?.includes('Only PDF and DOCX'))
    return res.status(400).json({ error: err.message });
  next(err);
});

export default router;
