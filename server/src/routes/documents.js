import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import authMiddleware from '../middleware/auth.js';
import supabase from '../config/supabase.js';
import { extractText } from '../services/extraction.js';

const router = Router();
router.use(authMiddleware);

// Multer: temp storage, 20MB limit
const upload = multer({
  dest: '/tmp/docuquery-uploads',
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

  // 1. Upload to Supabase Storage
  const fileBuffer = await import('node:fs/promises').then((fs) =>
    fs.readFile(req.file.path)
  );

  const { error: storageError } = await supabase.storage
    .from('documents')
    .upload(storagePath, fileBuffer, {
      contentType: req.file.mimetype,
      upsert: false,
    });

  // Clean up temp file
  await unlink(req.file.path).catch(() => {});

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
    console.error('DB insert error:', dbError);
    return res.status(500).json({ error: 'Failed to save document metadata' });
  }

  // 3. Extract text (async — update status when done)
  extractText(req.file.path || storagePath, fileType)
    .then(async (text) => {
      await supabase
        .from('documents')
        .update({ extracted_text: text, status: 'processed' })
        .eq('id', documentId);
    })
    .catch(async (err) => {
      console.error('Text extraction failed:', err);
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
