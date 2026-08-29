import { supabase } from '../supabase.js';
import { apiFetch } from '../api.js';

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
    processed: ['✅ Processed', 'status-success'],
    failed: ['❌ Failed', 'status-failed'],
  };
  const [label, cls] = map[status] || [status, ''];
  return `<span class="status-badge ${cls}">${label}</span>`;
}

function typeIcon(type) {
  return type === 'pdf' ? '📄' : '📝';
}

export async function renderDashboard() {
  const { data: { user } } = await supabase.auth.getUser();
  const app = document.getElementById('app');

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

        <!-- Upload Area -->
        <div class="upload-zone" id="upload-zone">
          <div class="upload-icon">📎</div>
          <p class="upload-text">Drag & drop a file here, or <label for="file-input" class="upload-link">browse</label></p>
          <p class="upload-hint">Supports PDF and DOCX — up to 20 MB</p>
          <input type="file" id="file-input" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden />
        </div>
        <div id="upload-status" class="upload-status" hidden></div>

        <!-- Document List -->
        <div id="doc-list" class="doc-list">
          <div class="loading-placeholder">Loading documents...</div>
        </div>
      </main>
    </div>
  `;

  // Logout
  document.getElementById('logout-btn').addEventListener('click', async () => {
    await supabase.auth.signOut();
    window.dispatchEvent(new Event('auth-change'));
  });

  // Upload handling
  const zone = document.getElementById('upload-zone');
  const fileInput = document.getElementById('file-input');
  const statusEl = document.getElementById('upload-status');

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
      statusEl.textContent = `${file.name} uploaded — extracting text...`;
      loadDocuments();

      // Poll for processing completion
      pollDocument(data.document.id);
    } catch (err) {
      statusEl.className = 'upload-status status-failed';
      statusEl.textContent = `Error: ${err.message}`;
    }
  }

  function pollDocument(docId) {
    const interval = setInterval(async () => {
      try {
        const doc = await apiFetch(`/documents/${docId}`);
        if (doc.document.status === 'processed' || doc.document.status === 'failed') {
          clearInterval(interval);
          if (doc.document.status === 'processed') {
            statusEl.className = 'upload-status status-success';
            statusEl.textContent = 'Document processed and ready!';
          } else {
            statusEl.className = 'upload-status status-failed';
            statusEl.textContent = 'Text extraction failed.';
          }
          loadDocuments();
        }
      } catch {
        clearInterval(interval);
      }
    }, 2000);
  }

  // Load documents
  async function loadDocuments() {
    const listEl = document.getElementById('doc-list');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const data = await apiFetch('/documents');
      if (!data.documents?.length) {
        listEl.innerHTML = '<div class="empty-state">No documents yet. Upload a PDF or DOCX to get started.</div>';
        return;
      }
      listEl.innerHTML = data.documents.map((doc) => `
        <div class="doc-row">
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
      `).join('');

      // Delete handlers
      listEl.querySelectorAll('[data-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.delete;
          if (!confirm('Delete this document?')) return;
          try {
            await apiFetch(`/documents/${id}`, { method: 'DELETE' });
            loadDocuments();
          } catch (err) {
            alert('Delete failed: ' + err.message);
          }
        });
      });
    } catch {
      listEl.innerHTML = '<div class="empty-state">Failed to load documents.</div>';
    }
  }

  loadDocuments();
}
