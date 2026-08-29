import { Router } from 'express';
import authMiddleware from '../middleware/auth.js';
import supabase from '../config/supabase.js';
import { answerQuestion } from '../services/rag.js';

const router = Router();
router.use(authMiddleware);

// UUID format check
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MESSAGE_LENGTH = 2000;

// ── Send a message and get RAG answer ────────────────────────────
// POST /api/chat
// Body: { message: "...", document_id: "uuid", conversation_id?: "uuid" }
router.post('/', async (req, res) => {
  const { message, document_id, conversation_id } = req.body;
  const userId = req.user.id;

  // Input validation
  if (!message || typeof message !== 'string' || message.trim().length === 0) {
    return res.status(400).json({ error: 'Message is required' });
  }
  if (message.trim().length > MAX_MESSAGE_LENGTH) {
    return res.status(400).json({ error: `Message too long (max ${MAX_MESSAGE_LENGTH} characters)` });
  }
  if (!document_id || typeof document_id !== 'string' || !UUID_RE.test(document_id)) {
    return res.status(400).json({ error: 'Invalid document_id format' });
  }
  if (conversation_id !== undefined && conversation_id !== null) {
    if (typeof conversation_id !== 'string' || !UUID_RE.test(conversation_id)) {
      return res.status(400).json({ error: 'Invalid conversation_id format' });
    }
  }

  try {
    // 1. Get RAG answer (includes document ownership check)
    const { answer, sources, timings } = await answerQuestion(
      userId,
      document_id,
      message.trim()
    );

    // 2. Get or create conversation
    let convId = conversation_id;
    if (!convId) {
      // Create a new conversation for this document
      const { data: doc } = await supabase
        .from('documents')
        .select('filename, user_id')
        .eq('id', document_id)
        .single();

      // Re-verify ownership before creating conversation
      if (!doc || doc.user_id !== userId) {
        return res.status(403).json({ error: 'Document not found' });
      }

      const { data: conv, error: convErr } = await supabase
        .from('conversations')
        .insert({
          user_id: userId,
          title: `Q&A: ${doc.filename}`,
        })
        .select()
        .single();

      if (convErr) throw new Error('Failed to create conversation');
      convId = conv.id;
    } else {
      // Verify existing conversation belongs to this user
      const { data: existingConv } = await supabase
        .from('conversations')
        .select('id')
        .eq('id', convId)
        .eq('user_id', userId)
        .single();

      if (!existingConv) {
        return res.status(403).json({ error: 'Conversation not found' });
      }
    }

    // 3. Save user message
    await supabase.from('messages').insert({
      conversation_id: convId,
      role: 'user',
      content: message.trim(),
      sources: [],
    });

    // 4. Save assistant response with sources
    await supabase.from('messages').insert({
      conversation_id: convId,
      role: 'assistant',
      content: answer,
      sources: sources,
    });

    // 5. Return response
    res.json({
      answer,
      sources,
      conversation_id: convId,
      timings,
    });
  } catch (err) {
    console.error('[Chat] Error:', err.message);
    // Sanitize error — do not expose internal details
    const safeMessage = err.message.includes('not configured')
      ? 'LLM service not configured'
      : err.message.includes('failed')
        ? 'An error occurred while processing your request'
        : err.message.includes('not found') || err.message.includes('access denied')
          ? 'Document not found'
          : 'An error occurred while processing your request';
    res.status(500).json({ error: safeMessage });
  }
});

// ── List user's conversations ────────────────────────────────────
// GET /api/chat/conversations
router.get('/conversations', async (req, res) => {
  const { data, error } = await supabase
    .from('conversations')
    .select('id, title, created_at, updated_at')
    .eq('user_id', req.user.id)
    .order('updated_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch conversations' });
  res.json({ conversations: data || [] });
});

// ── Get messages for a conversation ──────────────────────────────
// GET /api/chat/conversations/:id
router.get('/conversations/:id', async (req, res) => {
  // First verify the conversation belongs to the user
  const { data: conv, error: convErr } = await supabase
    .from('conversations')
    .select('id, title, created_at')
    .eq('id', req.params.id)
    .eq('user_id', req.user.id)
    .single();

  if (convErr || !conv) return res.status(404).json({ error: 'Conversation not found' });

  const { data: messages, error: msgErr } = await supabase
    .from('messages')
    .select('id, role, content, sources, created_at')
    .eq('conversation_id', req.params.id)
    .order('created_at', { ascending: true });

  if (msgErr) return res.status(500).json({ error: 'Failed to fetch messages' });

  res.json({ conversation: conv, messages: messages || [] });
});

// ── Delete a conversation ────────────────────────────────────────
// DELETE /api/chat/conversations/:id
router.delete('/conversations/:id', async (req, res) => {
  const { error } = await supabase
    .from('conversations')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.user.id);

  if (error) return res.status(500).json({ error: 'Failed to delete conversation' });
  res.json({ success: true });
});

export default router;
