import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';
import supabase from '../config/supabase.js';

const router = Router();
router.use(authMiddleware);

// ── Dashboard aggregation ───────────────────────────────────────
// GET /api/dashboard
// Returns real user-scoped stats, recent documents, and recent activity.
router.get('/', async (req, res) => {
  const userId = req.user.id;

  try {
    // Fetch all data in parallel
    const [docsResult, analysesResult, convsResult] = await Promise.all([
      supabase
        .from('documents')
        .select('id, filename, file_type, file_size, status, created_at, updated_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('analyses')
        .select('id, type, document_ids, result, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('conversations')
        .select('id, title, created_at, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false }),
    ]);

    if (docsResult.error) throw new Error('Failed to fetch documents');
    if (analysesResult.error) throw new Error('Failed to fetch analyses');
    if (convsResult.error) throw new Error('Failed to fetch conversations');

    const documents = docsResult.data || [];
    const analyses = analysesResult.data || [];
    const conversations = convsResult.data || [];

    // ── Stats ──
    const stats = {
      documents: documents.length,
      ready: documents.filter(d => d.status === 'ready').length,
      processing: documents.filter(d => d.status === 'processing' || d.status === 'uploaded').length,
      failed: documents.filter(d => d.status === 'failed').length,
      analyses: analyses.length,
      conversations: conversations.length,
    };

    // ── Recent documents (top 5) ──
    const recentDocuments = documents.slice(0, 5);

    // ── Recent activity ──
    // Derive from real data: document uploads, analyses, conversations
    const activity = [];

    // Document uploads/updates
    for (const doc of documents.slice(0, 10)) {
      activity.push({
        type: 'document',
        action: doc.status === 'ready'
          ? 'Document ready'
          : doc.status === 'failed'
            ? 'Document processing failed'
            : doc.status === 'processing'
              ? 'Document processing'
              : 'Document uploaded',
        detail: doc.filename,
        icon: doc.status === 'ready' ? '✅' : doc.status === 'failed' ? '❌' : '⚙️',
        timestamp: doc.updated_at || doc.created_at,
        documentId: doc.id,
      });
    }

    // Analyses
    for (const a of analyses.slice(0, 10)) {
      const typeLabel = a.type === 'extraction'
        ? `Extracted data from document`
        : a.type === 'comparison'
          ? `Compared documents`
          : `Reviewed document`;
      const typeIcon = a.type === 'extraction' ? '📋' : a.type === 'comparison' ? '⚖️' : '🔍';

      // Try to get a meaningful detail from the result
      let detail = '';
      if (a.type === 'extraction' && a.result?.extractionType) {
        detail = `Type: ${a.result.extractionType}`;
      } else if (a.type === 'comparison' && a.result?.comparisonType) {
        detail = `Type: ${a.result.comparisonType}`;
      } else if (a.type === 'review' && a.result?.reviewType) {
        detail = a.result.riskLevel
          ? `Risk: ${a.result.riskLevel}`
          : `Type: ${a.result.reviewType}`;
      }

      activity.push({
        type: a.type,
        action: typeLabel,
        detail,
        icon: typeIcon,
        timestamp: a.created_at,
      });
    }

    // Conversations (use updated_at for last activity)
    for (const c of conversations.slice(0, 10)) {
      activity.push({
        type: 'conversation',
        action: 'Asked a question',
        detail: c.title || 'Untitled conversation',
        icon: '💬',
        timestamp: c.updated_at,
      });
    }

    // Sort activity by timestamp, most recent first, limit 15
    activity.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const recentActivity = activity.slice(0, 15);

    res.json({ stats, recentDocuments, recentActivity });
  } catch (err) {
    console.error('[Dashboard] Error:', err.message);
    res.status(500).json({ error: 'Failed to load dashboard data' });
  }
});

export default router;
