import { supabase } from '../supabase.js';
import { apiFetch } from '../api.js';

// Track active poll intervals to prevent duplicates
const activePolls = new Map();

function formatSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });
}

function statusBadge(status) {
  const map = {
    uploaded: ['⏳ Uploaded', 'status-pending'],
    processing: ['⚙️ Processing', 'status-processing'],
    ready: ['✅ Ready', 'status-success'],
    processed: ['✅ Ready', 'status-success'],
    failed: ['❌ Failed', 'status-failed'],
  };
  const [label, cls] = map[status] || [status, ''];
  return `<span class="status-badge ${cls}">${label}</span>`;
}

function typeIcon(type) {
  return type === 'pdf' ? '📄' : '📝';
}

function renderDocRow(doc) {
  return `
    <div class="doc-row" data-doc-id="${doc.id}">
      <div class="doc-info">
        <span class="doc-icon">${typeIcon(doc.file_type)}</span>
        <div>
          <div class="doc-name">${doc.filename}</div>
          <div class="doc-meta">${formatSize(doc.file_size)} · ${formatDate(doc.created_at)}</div>
        </div>
      </div>
      <div class="doc-actions">
        ${statusBadge(doc.status)}
        <button class="btn-icon" data-delete="${doc.id}" title="Delete">🗑️</button>
      </div>
    </div>
  `;
}

// Escape HTML to prevent XSS
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function renderMessage(msg) {
  const isUser = msg.role === 'user';
  let sourcesHtml = '';

  if (!isUser && msg.sources && msg.sources.length > 0) {
    const sourceItems = msg.sources.map((s, i) => {
      const page = s.page_number ? ` — Page ${s.page_number}` : '';
      const sim = s.similarity ? ` (${Math.round(s.similarity * 100)}% match)` : '';
      return `
        <div class="source-item">
          <span class="source-num">[${i + 1}]</span>
          <span class="source-text">${escapeHtml(s.content.substring(0, 150))}${s.content.length > 150 ? '...' : ''}</span>
          <span class="source-meta">${page}${sim}</span>
        </div>`;
    }).join('');

    sourcesHtml = `<div class="sources-section"><div class="sources-label">📎 Sources</div>${sourceItems}</div>`;
  }

  // Escape content first, then convert [Source N] references to styled badges
  let content = escapeHtml(msg.content)
    .replace(/\[Source (\d+)\]/g, '<span class="source-ref">[$1]</span>');

  return `
    <div class="chat-message ${isUser ? 'msg-user' : 'msg-assistant'}">
      <div class="msg-avatar">${isUser ? '👤' : '🤖'}</div>
      <div class="msg-body">
        <div class="msg-content">${content}</div>
        ${sourcesHtml}
      </div>
    </div>
  `;
}

function renderSourceCitation(sources) {
  if (!sources || sources.length === 0) return '';
  const items = sources.map((s, i) => {
    const page = s.page_number ? ` — Page ${s.page_number}` : '';
    const sim = s.similarity ? ` (${Math.round(s.similarity * 100)}% match)` : '';
    return `<div class="source-item">
      <span class="source-num">[${i + 1}]</span>
      <span class="source-text">${s.content.substring(0, 200)}${s.content.length > 200 ? '...' : ''}</span>
      <span class="source-meta">${page}${sim}</span>
    </div>`;
  }).join('');
  return `<div class="sources-section"><div class="sources-label">📎 Sources</div>${items}</div>`;
}

let currentConversationId = null;
let readyDocs = [];
let selectedDocId = null;

export async function renderDashboard() {
  const { data: { user } } = await supabase.auth.getUser();
  console.log('[Dashboard] Current user:', user?.id, user?.email);
  const app = document.getElementById('app');

  // Clear any existing poll intervals
  activePolls.forEach((interval) => clearInterval(interval));
  activePolls.clear();
  currentConversationId = null;
  selectedDocId = null;

  app.innerHTML = `
    <div class="dashboard-page">
      <header class="dashboard-header">
        <h1 class="logo">DocuQuery</h1>
        <div class="header-right">
          <span class="user-email">${user?.email || ''}</span>
          <button class="btn btn-ghost" id="logout-btn">Logout</button>
        </div>
      </header>
      <main class="dashboard-main">
        <div class="dashboard-top">
          <div>
            <h2>Documents</h2>
            <p style="color: var(--text-muted); font-size: 0.9rem;">Upload PDF or DOCX files for AI analysis</p>
          </div>
        </div>

        <div class="upload-zone" id="upload-zone">
          <div class="upload-icon">📎</div>
          <p class="upload-text">Drag & drop a file here, or <label for="file-input" class="upload-link">browse</label></p>
          <p class="upload-hint">Supports PDF and DOCX — up to 20 MB</p>
          <input type="file" id="file-input" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden />
        </div>
        <div id="upload-status" class="upload-status" hidden></div>

        <div id="doc-list" class="doc-list">
          <div class="loading-placeholder">Loading documents...</div>
        </div>

        <!-- Chat Section -->
        <div class="chat-section" id="chat-section">
          <div class="chat-header">
            <h2>💬 Ask your documents</h2>
          </div>

          <div class="chat-doc-selector">
            <label for="chat-doc-select">Select a document:</label>
            <select id="chat-doc-select" class="chat-select">
              <option value="">— Choose a ready document —</option>
            </select>
          </div>

          <div class="chat-messages" id="chat-messages">
            <div class="chat-empty">
              <div class="chat-empty-icon">💬</div>
              <p>Select a document and ask a question about it.</p>
            </div>
          </div>

          <div class="chat-input-area">
            <div class="chat-input-row">
              <input type="text" id="chat-input" class="chat-input" placeholder="Ask a question about the selected document..." maxlength="2000" disabled />
              <button id="chat-send" class="btn btn-primary chat-send-btn" disabled>Send</button>
            </div>
          </div>
        </div>
      </main>
    </div>
  `;

  const listEl = document.getElementById('doc-list');
  const statusEl = document.getElementById('upload-status');
  const zone = document.getElementById('upload-zone');
  const fileInput = document.getElementById('file-input');
  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const chatSend = document.getElementById('chat-send');
  const docSelect = document.getElementById('chat-doc-select');

  // Logout
  document.getElementById('logout-btn').addEventListener('click', async () => {
    activePolls.forEach((interval) => clearInterval(interval));
    activePolls.clear();
    await supabase.auth.signOut();
    window.dispatchEvent(new Event('auth-change'));
  });

  // Drag & drop
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    if (e.dataTransfer.files.length) handleUpload(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length) handleUpload(fileInput.files[0]);
    fileInput.value = '';
  });

  // ── Document selector ───────────────────────────────────────────
  function updateDocSelector() {
    const prev = docSelect.value;
    docSelect.innerHTML = '<option value="">— Choose a ready document —</option>';
    readyDocs.forEach((doc) => {
      const opt = document.createElement('option');
      opt.value = doc.id;
      opt.textContent = `${typeIcon(doc.file_type)} ${doc.filename}`;
      docSelect.appendChild(opt);
    });
    // Restore previous selection if still available
    if (prev && readyDocs.find((d) => d.id === prev)) {
      docSelect.value = prev;
    }
  }

  docSelect.addEventListener('change', () => {
    selectedDocId = docSelect.value || null;
    currentConversationId = null;
    chatInput.disabled = !selectedDocId;
    chatSend.disabled = !selectedDocId;
    if (selectedDocId) {
      chatMessages.innerHTML = `
        <div class="chat-empty">
          <div class="chat-empty-icon">💬</div>
          <p>Ask a question about this document.</p>
        </div>`;
    } else {
      chatMessages.innerHTML = `
        <div class="chat-empty">
          <div class="chat-empty-icon">💬</div>
          <p>Select a document and ask a question about it.</p>
        </div>`;
    }
  });

  // ── Chat send ───────────────────────────────────────────────────
  async function sendChatMessage() {
    const text = chatInput.value.trim();
    if (!text || !selectedDocId) return;

    chatInput.value = '';
    chatInput.disabled = true;
    chatSend.disabled = true;

    // Show user message
    chatMessages.innerHTML += renderMessage({ role: 'user', content: text });
    chatMessages.scrollTop = chatMessages.scrollHeight;

    // Show loading
    const loadingId = 'loading-' + Date.now();
    chatMessages.innerHTML += `
      <div class="chat-message msg-assistant" id="${loadingId}">
        <div class="msg-avatar">🤖</div>
        <div class="msg-body">
          <div class="msg-content typing-indicator">
            <span class="dot"></span><span class="dot"></span><span class="dot"></span>
          </div>
        </div>
      </div>`;
    chatMessages.scrollTop = chatMessages.scrollHeight;

    try {
      const data = await apiFetch('/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          document_id: selectedDocId,
          conversation_id: currentConversationId,
        }),
      });

      currentConversationId = data.conversation_id;

      // Remove loading indicator
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();

      // Show assistant response
      chatMessages.innerHTML += renderMessage({
        role: 'assistant',
        content: data.answer,
        sources: data.sources,
      });
      chatMessages.scrollTop = chatMessages.scrollHeight;
    } catch (err) {
      const loadingEl = document.getElementById(loadingId);
      if (loadingEl) loadingEl.remove();

      chatMessages.innerHTML += `
        <div class="chat-message msg-assistant">
          <div class="msg-avatar">🤖</div>
          <div class="msg-body">
            <div class="msg-content msg-error">Error: ${err.message}</div>
          </div>
        </div>`;
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }

    chatInput.disabled = !selectedDocId;
    chatSend.disabled = !selectedDocId;
    chatInput.focus();
  }

  chatSend.addEventListener('click', sendChatMessage);
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  // ── Upload handler ─────────────────────────────────────────────
  async function handleUpload(file) {
    statusEl.hidden = false;
    statusEl.className = 'upload-status status-processing';
    statusEl.textContent = `Uploading ${file.name}...`;

    const formData = new FormData();
    formData.append('file', file);

    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || 'Upload failed');

      statusEl.className = 'upload-status status-success';
      statusEl.textContent = `${file.name} uploaded — processing...`;

      await loadDocuments();
      startPolling(data.document.id);
    } catch (err) {
      statusEl.className = 'upload-status status-failed';
      statusEl.textContent = `Error: ${err.message}`;
    }
  }

  // ── Polling ────────────────────────────────────────────────────
  function startPolling(docId) {
    if (activePolls.has(docId)) return;

    const interval = setInterval(async () => {
      try {
        const { document: doc } = await apiFetch(`/documents/${docId}`);

        if (doc.status === 'ready' || doc.status === 'failed') {
          clearInterval(interval);
          activePolls.delete(docId);

          if (doc.status === 'ready') {
            statusEl.className = 'upload-status status-success';
            statusEl.textContent = 'Document processed and ready!';
          } else {
            const errMsg = doc.metadata?.error || 'Processing failed';
            statusEl.className = 'upload-status status-failed';
            statusEl.textContent = `Failed: ${errMsg}`;
          }
        }

        await loadDocuments();
      } catch {
        clearInterval(interval);
        activePolls.delete(docId);
      }
    }, 2000);

    activePolls.set(docId, interval);
  }

  // ── Load documents ─────────────────────────────────────────────
  async function loadDocuments() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        console.warn('[Dashboard] No session — cannot load documents');
        return;
      }
      console.log('[Dashboard] Fetching documents...');

      const data = await apiFetch('/documents');
      console.log('[Dashboard] Documents received:', data.documents?.length ?? 0);

      if (!data.documents?.length) {
        listEl.innerHTML = '<div class="empty-state">No documents yet — upload your first document.</div>';
        readyDocs = [];
        updateDocSelector();
        return;
      }

      listEl.innerHTML = data.documents.map(renderDocRow).join('');

      // Update ready docs for chat selector
      readyDocs = data.documents.filter((d) => d.status === 'ready');
      updateDocSelector();

      // Attach delete handlers
      listEl.querySelectorAll('[data-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.delete;
          if (!confirm('Delete this document?')) return;
          try {
            await apiFetch(`/documents/${id}`, { method: 'DELETE' });
            if (activePolls.has(id)) {
              clearInterval(activePolls.get(id));
              activePolls.delete(id);
            }
            // If deleted doc was selected for chat, clear selection
            if (selectedDocId === id) {
              selectedDocId = null;
              docSelect.value = '';
              chatInput.disabled = true;
              chatSend.disabled = true;
            }
            await loadDocuments();
          } catch (err) {
            alert('Delete failed: ' + err.message);
          }
        });
      });

      // Auto-start polling for any documents still processing
      data.documents.forEach((doc) => {
        if (doc.status === 'processing' || doc.status === 'uploaded') {
          startPolling(doc.id);
        }
      });
    } catch (err) {
      console.error('[Dashboard] Failed to load documents:', err);
      listEl.innerHTML = `<div class="empty-state">Failed to load documents: ${err.message}</div>`;
    }
  }

  // Initial load
  await loadDocuments();
}
