import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import authMiddleware from '../middleware/auth.js';
import supabase from '../config/supabase.js';
import { extractText } from '../services/extraction.js';
import { chunkText } from '../services/chunking.js';
import { generateEmbeddings } from '../services/embeddings.js';

const router = Router();
router.use(authMiddleware);

// Processing timeout: 5 minutes max per document
const PROCESSING_TIMEOUT_MS = 5 * 60 * 1000;

// ── Full processing pipeline: extract → chunk → embed ─────────────
async function processDocument(documentId, fileType, buffer) {
  const t0 = Date.now();
  let t;

  // 1. Extract text
  t = Date.now();
  const text = await extractText(buffer, fileType);
  const extractionMs = Date.now() - t;
  console.log(`[Processing] Extraction: ${extractionMs}ms (${text.length} chars)`);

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

  // 3. Chunk
  t = Date.now();
  const chunks = chunkText(text, documentId);
  console.log(`[Processing] Chunking: ${Date.now() - t}ms (${chunks.length} chunks)`);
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

  // 2. Create document record with status 'processing'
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

  // 3. Process: extract → chunk → embed (async, uses buffer)
  runProcessDocument(documentId, fileType, fileBuffer).catch(async (err) => {
    console.error(`[Processing] FAILED for ${documentId}:`, err.message);
    await supabase
      .from('documents')
      .update({ status: 'failed', metadata: { error: err.message } })
      .eq('id', documentId);
  });

  res.status(201).json({ document: doc });
});

// ── List documents ─────────────────────────────────────────────────
router.get('/', async (req, res) => {
  const { data, error } = await supabase
    .from('documents')
    .select('id, filename, file_type, file_size, status, created_at, updated_at')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch documents' });
  res.json({ documents: data });
});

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
  // Get document to find storage path
  const { data: doc, error: fetchError } = await supabase
    .from('documents')
    .select('id, file_path')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (fetchError || !doc) return res.status(404).json({ error: 'Document not found' });

  // Delete from storage
  await supabase.storage.from('documents').remove([doc.file_path]);

  // Delete from database (cascades to chunks)
  const { error: deleteError } = await supabase
    .from('documents')
    .delete()
    .eq('id', doc.id);

  if (deleteError) return res.status(500).json({ error: 'Failed to delete document' });
  res.json({ success: true });
});

// ── Semantic Search ───────────────────────────────────────────────
router.post('/search', async (req, res) => {
  const { query, document_id, limit = 5 } = req.body;

  if (!query || typeof query !== 'string' || query.trim().length === 0) {
    return res.status(400).json({ error: 'Query is required' });
  }

  // 1. Generate query embedding
  let queryEmbedding;
  try {
    [queryEmbedding] = await generateEmbeddings([query.trim()]);
  } catch (err) {
    console.error('Embedding generation failed:', err);
    return res.status(500).json({ error: 'Failed to generate search embedding' });
  }

  // 2. Search using pgvector function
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
