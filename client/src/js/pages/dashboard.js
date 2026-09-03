import { supabase } from '../supabase.js';
import { apiFetch, API_BASE } from '../api.js';
import { showToast, showConfirm } from '../toast.js';

const activePolls = new Map();
let currentConversationId = null;
let readyDocs = [];
let reviewDocs = [];
let selectedDocId = null;
let currentPage = 'dashboard';
let dashboardData = null;
let currentSources = [];
let conversationList = [];
let allDocs = [];
let docSortKey = 'newest';
let docFilterStatus = 'all';
let docFilterType = 'all';
let docSearchQuery = '';
let renderGeneration = 0;

// ── Navigation cache ──────────────────────────────────────────
let cachedUser = null;
let docsCache = null;
let docsCacheTime = 0;
const DOCS_CACHE_MS = 30000; // 30s stale-while-revalidate
let _dashLoading = null; // prevents concurrent renderDashboard() calls

function formatSize(bytes) {
  if (!bytes) return '—';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}
function formatDate(iso) { return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
function timeAgo(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}
function escapeHtml(str) { const d = document.createElement('div'); d.textContent = str; return d.innerHTML; }

/**
 * Safe Markdown renderer — converts basic Markdown to HTML.
 * Escapes all HTML first to prevent XSS, then applies Markdown rules.
 * Supports: bold, italic, inline code, headers, bullet lists, numbered lists, [Source N] refs.
 */
function renderMarkdown(text) {
  if (!text) return '';
  // 1. Escape all HTML to prevent XSS
  let safe = escapeHtml(text);
  // 2. Inline code: `code`
  safe = safe.replace(/`([^`]+)`/g, '<code class="md-inline-code">$1</code>');
  // 3. Bold: **text** or __text__
  safe = safe.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  safe = safe.replace(/__(.+?)__/g, '<strong>$1</strong>');
  // 4. Italic: *text* or _text_ (but not inside bold)
  safe = safe.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');
  safe = safe.replace(/(?<!_)_(?!_)(.+?)(?<!_)_(?!_)/g, '<em>$1</em>');
  // 5. [Source N] and [Sources N-M] references → styled spans (must run before italic parsing)
  safe = safe.replace(/\[Sources?\s+(\d+(?:[\s\u2010\-–]+\d+)*)\]/g, '<span class="source-ref">$1</span>');
  // 6. Split into lines for block-level processing
  const lines = safe.split('\n');
  const result = [];
  let inUl = false;
  let inOl = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ulMatch = line.match(/^\s*[-*]\s+(.+)/);
    const olMatch = line.match(/^\s*\d+\.\s+(.+)/);
    const h3Match = line.match(/^###\s+(.+)/);
    const h2Match = line.match(/^##\s+(.+)/);
    const h1Match = line.match(/^#\s+(.+)/);
    if (ulMatch) {
      if (!inUl) { if (inOl) { result.push('</ol>'); inOl = false; } result.push('<ul class="md-list">'); inUl = true; }
      result.push('<li>' + ulMatch[1] + '</li>');
    } else if (olMatch) {
      if (!inOl) { if (inUl) { result.push('</ul>'); inUl = false; } result.push('<ol class="md-list">'); inOl = true; }
      result.push('<li>' + olMatch[1] + '</li>');
    } else {
      if (inUl) { result.push('</ul>'); inUl = false; }
      if (inOl) { result.push('</ol>'); inOl = false; }
      if (h1Match) result.push('<h4 class="md-h1">' + h1Match[1] + '</h4>');
      else if (h2Match) result.push('<h4 class="md-h1">' + h2Match[1] + '</h4>');
      else if (h3Match) result.push('<h5 class="md-h2">' + h3Match[1] + '</h5>');
      else if (line.trim() === '') result.push('<br>');
      else result.push('<p class="md-para">' + line + '</p>');
    }
  }
  if (inUl) result.push('</ul>');
  if (inOl) result.push('</ol>');
  return result.join('\n');
}

function statusBadge(status) {
  const map = { uploaded: ['Pending', 'badge-pending'], processing: ['Processing', 'badge-processing'], ready: ['Ready', 'badge-success'], processed: ['Ready', 'badge-success'], failed: ['Failed', 'badge-failed'] };
  const [label, cls] = map[status] || [status, ''];
  const dots = { uploaded: '○', processing: '●', ready: '●', processed: '●', failed: '●' };
  return `<span class="badge ${cls}">${dots[status] || '•'} ${label}</span>`;
}
function typeIcon(type) { return type === 'pdf' ? '📄' : '📝'; }
function userInitial(email) { return (email || '?')[0].toUpperCase(); }
function userName(email) { return email ? email.split('@')[0] : 'User'; }

// ══════════════════════════════════════════════════════════════
// APP SHELL
// ══════════════════════════════════════════════════════════════
function renderShell(user, content) {
  const navItems = [
    { id: 'dashboard', icon: '🏠', label: 'Dashboard' },
    { id: 'documents', icon: '📄', label: 'Documents' },
    { id: 'chat', icon: '✦', label: 'Ask AI' },
    { id: 'compare', icon: '⚖️', label: 'Compare' },
    { id: 'review', icon: '🔍', label: 'Review' },
  ];
  const navHTML = navItems.map(n =>
    `<a class="sidebar-nav-item ${currentPage === n.id ? 'active' : ''}" data-nav="${n.id}">
      <span class="sidebar-nav-icon">${n.icon}</span>
      <span class="sidebar-nav-label">${n.label}</span>
    </a>`
  ).join('');

  return `
    <div class="app-layout">
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-header">
          <img src="/assets/logo-full.svg" alt="DocuQuery" class="sidebar-logo-img" />
        </div>
        <nav class="sidebar-nav" role="navigation" aria-label="Main navigation">
          <div class="sidebar-section-label">Workspace</div>
          ${navHTML}
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-user">
            <div class="sidebar-avatar">${userInitial(user?.email)}</div>
            <div class="sidebar-user-info">
              <div class="sidebar-user-name">${escapeHtml(userName(user?.email))}</div>
              <div class="sidebar-user-email">${escapeHtml(user?.email || '')}</div>
            </div>
            <button class="sidebar-logout" id="logout-btn" title="Sign out" aria-label="Sign out">↪</button>
          </div>
        </div>
      </aside>
      <div class="sidebar-overlay" id="sidebar-overlay"></div>
      <div class="app-main">
        <header class="app-topbar">
          <button class="topbar-menu-btn" id="mobile-menu-btn" aria-label="Open menu">☰</button>
          <div class="topbar-search" id="topbar-search" role="button" tabindex="0" aria-label="Search documents">
            <span class="topbar-search-icon">🔎</span>
            <span class="topbar-search-text">Search your documents...</span>
          </div>
          <div class="topbar-right">
            <div class="topbar-avatar" id="topbar-user-btn" role="button" tabindex="0" aria-label="User menu">
              ${userInitial(user?.email)}
            </div>
          </div>
        </header>
        <main class="app-content">
          ${content}
        </main>
      </div>
    </div>
  `;
}

// ══════════════════════════════════════════════════════════════
// DASHBOARD PAGE
// ══════════════════════════════════════════════════════════════
function renderDashboardPage(user) {
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return `
    <div class="page-dash">
      <div class="page-dash-header">
        <div>
          <h1 class="page-dash-greeting">${greet}, ${escapeHtml(userName(user?.email))}</h1>
          <p class="page-dash-sub">Search, understand and work with your documents.</p>
        </div>
        <button class="btn btn-primary" id="dash-upload-btn">+ Upload document</button>
      </div>

      <!-- Hero Search -->
      <div class="dash-hero-search">
        <h2>What are you looking for?</h2>
        <div class="dash-search-bar" id="dash-search-bar">
          <span class="dash-search-icon">🔎</span>
          <input type="text" class="dash-search-input" id="dash-search-input" placeholder="Ask anything across your documents..." aria-label="Search your documents" />
          <button class="btn btn-primary btn-sm" id="dash-search-ask">Ask AI →</button>
        </div>
        <div class="dash-search-suggestions">
          <span class="dash-search-label">Try asking:</span>
          <span class="dash-search-sug">"Where is the termination clause?"</span>
          <span class="dash-search-sug">"Which vendor has the longest warranty?"</span>
          <span class="dash-search-sug">"Find every mention of payment terms"</span>
        </div>
      </div>

      <!-- Stats -->
      <div class="dash-stats" id="dashboard-stats">
        <div class="dash-stat-card"><div class="dash-stat-icon">📁</div><div class="dash-stat-value" id="stat-total">—</div><div class="dash-stat-label">Documents</div></div>
        <div class="dash-stat-card"><div class="dash-stat-icon">✅</div><div class="dash-stat-value" id="stat-ready">—</div><div class="dash-stat-label">Ready</div></div>
        <div class="dash-stat-card"><div class="dash-stat-icon">🔍</div><div class="dash-stat-value" id="stat-analyses">—</div><div class="dash-stat-label">AI Analyses</div></div>
        <div class="dash-stat-card"><div class="dash-stat-icon">💬</div><div class="dash-stat-value" id="stat-conversations">—</div><div class="dash-stat-label">Conversations</div></div>
      </div>

      <!-- Quick Actions -->
      <div class="dash-section">
        <h3 class="dash-section-title">Quick Actions</h3>
        <div class="dash-quick-actions">
          <button class="dash-action-card" data-nav="chat"><div class="dash-action-icon">✦</div><div class="dash-action-info"><div class="dash-action-title">Ask AI</div><div class="dash-action-desc">Search your documents with AI</div></div></button>
          <button class="dash-action-card" data-nav="compare"><div class="dash-action-icon">⚖️</div><div class="dash-action-info"><div class="dash-action-title">Compare</div><div class="dash-action-desc">Compare two documents side by side</div></div></button>
          <button class="dash-action-card" data-nav="review"><div class="dash-action-icon">🔍</div><div class="dash-action-info"><div class="dash-action-title">Review</div><div class="dash-action-desc">Find risks, concerns and missing information</div></div></button>
          <button class="dash-action-card" id="qa-extract"><div class="dash-action-icon">📋</div><div class="dash-action-info"><div class="dash-action-title">Extract</div><div class="dash-action-desc">Turn document content into structured data</div></div></button>
        </div>
      </div>

      <div class="dash-grid-2col">
        <!-- Recent Documents -->
        <div class="dash-section">
          <div class="dash-section-header">
            <h3 class="dash-section-title">Recent documents</h3>
            <a class="dash-section-link" data-nav="documents">View all →</a>
          </div>
          <div id="dash-recent-docs" class="dash-docs-list">
            <div class="dash-loading"><span class="spinner"></span></div>
          </div>
        </div>

        <!-- Recent Activity -->
        <div class="dash-section">
          <div class="dash-section-header">
            <h3 class="dash-section-title">Recent activity</h3>
          </div>
          <div id="dash-activity" class="dash-activity-list">
            <div class="dash-loading"><span class="spinner"></span></div>
          </div>
        </div>
      </div>
    </div>
  `;
}

async function initDashboardPage(user) {
  const statsEl = document.getElementById('dashboard-stats');
  const recentDocsEl = document.getElementById('dash-recent-docs');
  const activityEl = document.getElementById('dash-activity');

  document.getElementById('dash-upload-btn')?.addEventListener('click', () => { currentPage = 'documents'; renderDashboard(); });
  document.getElementById('dash-search-ask')?.addEventListener('click', () => { currentPage = 'chat'; renderDashboard(); });
  document.getElementById('dash-search-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { currentPage = 'chat'; renderDashboard(); } });
  document.getElementById('qa-extract')?.addEventListener('click', () => { currentPage = 'chat'; renderDashboard(); });
  document.querySelectorAll('[data-nav]').forEach(btn => btn.addEventListener('click', () => { currentPage = btn.dataset.nav; renderDashboard(); }));

  try {
    dashboardData = await apiFetch('/dashboard');
    const s = dashboardData.stats;
    document.getElementById('stat-total').textContent = s.documents;
    document.getElementById('stat-ready').textContent = s.ready;
    document.getElementById('stat-analyses').textContent = s.analyses;
    document.getElementById('stat-conversations').textContent = s.conversations;
    renderRecentDocs(recentDocsEl, dashboardData.recentDocuments);
    renderActivity(activityEl, dashboardData.recentActivity);
  } catch (err) {
    recentDocsEl.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">⚠️</div><div class="dash-empty-title">Failed to load dashboard</div><div class="dash-empty-desc">${escapeHtml(err.message)}</div></div>`;
  }
}

function renderRecentDocs(el, docs) {
  if (!docs?.length) {
    el.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">📄</div><div class="dash-empty-title">No documents yet</div><div class="dash-empty-desc">Upload your first document to get started.</div><button class="btn btn-primary btn-sm" id="dash-upload-empty" style="margin-top:var(--sp-4)">Upload Document</button></div>`;
    document.getElementById('dash-upload-empty')?.addEventListener('click', () => { currentPage = 'documents'; renderDashboard(); });
    return;
  }
  el.innerHTML = docs.map(d => `
    <div class="dash-doc-row" data-nav="documents">
      <div class="dash-doc-left">
        <span class="dash-doc-icon">${typeIcon(d.file_type)}</span>
        <div>
          <div class="dash-doc-name">${escapeHtml(d.filename)}</div>
          <div class="dash-doc-meta">${formatSize(d.file_size)} · ${timeAgo(d.created_at)}</div>
        </div>
      </div>
      ${statusBadge(d.status)}
    </div>
  `).join('');
  el.querySelectorAll('[data-nav]').forEach(r => r.addEventListener('click', () => { currentPage = 'documents'; renderDashboard(); }));
}

function renderActivity(el, activity) {
  if (!activity?.length) {
    el.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">📋</div><div class="dash-empty-title">No activity yet</div><div class="dash-empty-desc">Upload a document or start a conversation.</div></div>`;
    return;
  }
  el.innerHTML = activity.map(a => `
    <div class="dash-activity-row">
      <span class="dash-activity-icon">${a.icon || '•'}</span>
      <div class="dash-activity-info">
        <div class="dash-activity-action">${escapeHtml(a.action)}</div>
        <div class="dash-activity-detail">${escapeHtml(a.detail || '')}</div>
      </div>
      <span class="dash-activity-time">${timeAgo(a.timestamp)}</span>
    </div>
  `).join('');
}

// ══════════════════════════════════════════════════════════════
// DOCUMENTS PAGE
// ══════════════════════════════════════════════════════════════
function renderDocumentsPage(user, docs) {
  const readyCount = docs.filter(d => d.status === 'ready').length;
  const processingCount = docs.filter(d => d.status === 'processing' || d.status === 'uploaded').length;
  const failedCount = docs.filter(d => d.status === 'failed').length;
  return `
    <div class="page-docs">
      <div class="page-header">
        <div><h1>Documents</h1><p>Manage your searchable document library.</p></div>
      </div>

      <div class="upload-zone" id="upload-zone" aria-label="Upload a document">
        <div class="upload-icon-big">↑</div>
        <div class="upload-title-text">Upload your documents</div>
        <div class="upload-subtitle">Drag & drop PDF or DOCX files here</div>
        <button type="button" id="browse-files-btn" class="btn btn-primary upload-browse-btn">Browse files</button>
        <div class="upload-formats">PDF, DOCX · Max 20 MB</div>
        <input type="file" id="file-input" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden />
      </div>
      <div id="upload-status" class="upload-status" hidden></div>

      <div class="docs-toolbar">
        <div class="docs-search-wrap">
          <span class="docs-search-icon">🔎</span>
          <input type="text" id="doc-search" class="docs-search-input" placeholder="Search documents..." aria-label="Search documents" />
        </div>
        <div class="docs-filters">
          <select id="doc-filter-status" class="docs-filter" aria-label="Filter by status"><option value="all">All statuses</option><option value="ready">Ready</option><option value="processing">Processing</option><option value="failed">Failed</option></select>
          <select id="doc-filter-type" class="docs-filter" aria-label="Filter by type"><option value="all">All types</option><option value="pdf">PDF</option><option value="docx">DOCX</option></select>
          <select id="doc-sort" class="docs-filter" aria-label="Sort documents"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option></select>
        </div>
      </div>

      <div class="docs-stats-grid">
        <div class="docs-stat"><span class="docs-stat-icon">📁</span><span class="docs-stat-val">${docs.length}</span><span class="docs-stat-lbl">Total</span></div>
        <div class="docs-stat"><span class="docs-stat-icon">✅</span><span class="docs-stat-val">${readyCount}</span><span class="docs-stat-lbl">Ready</span></div>
        <div class="docs-stat"><span class="docs-stat-icon">⚙️</span><span class="docs-stat-val">${processingCount}</span><span class="docs-stat-lbl">Processing</span></div>
        <div class="docs-stat"><span class="docs-stat-icon">❌</span><span class="docs-stat-val">${failedCount}</span><span class="docs-stat-lbl">Failed</span></div>
      </div>

      <div id="doc-list" class="doc-list"><div class="dash-loading"><span class="spinner"></span></div></div>
    </div>
  `;
}

function initDocumentsPage(docs) {
  const listEl = document.getElementById('doc-list');
  const statusEl = document.getElementById('upload-status');
  const zone = document.getElementById('upload-zone');
  const fileInput = document.getElementById('file-input');
  const searchInput = document.getElementById('doc-search');
  const filterStatus = document.getElementById('doc-filter-status');
  const filterType = document.getElementById('doc-filter-type');
  const sortSelect = document.getElementById('doc-sort');
  allDocs = docs;

  function getFilteredDocs() {
    let result = [...allDocs];
    if (docSearchQuery) { const q = docSearchQuery.toLowerCase(); result = result.filter(d => d.filename.toLowerCase().includes(q)); }
    if (docFilterStatus !== 'all') result = result.filter(d => d.status === docFilterStatus);
    if (docFilterType !== 'all') result = result.filter(d => d.file_type === docFilterType);
    switch (docSortKey) {
      case 'oldest': result.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)); break;
      case 'name-asc': result.sort((a, b) => a.filename.localeCompare(b.filename)); break;
      case 'name-desc': result.sort((a, b) => b.filename.localeCompare(a.filename)); break;
      default: result.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }
    return result;
  }

  function renderDocList() {
    const filtered = getFilteredDocs();
    if (!allDocs.length) { listEl.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">📄</div><div class="dash-empty-title">No documents yet</div><div class="dash-empty-desc">Upload your first PDF or DOCX to get started with AI-powered analysis.</div></div>`; return; }
    if (!filtered.length) { listEl.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">🔍</div><div class="dash-empty-title">No matching documents</div><div class="dash-empty-desc">Try another search or change your filters.</div></div>`; return; }
    listEl.innerHTML = `<div class="doc-table">
      <div class="doc-table-header"><span>Name</span><span>Type</span><span>Size</span><span>Status</span><span>Updated</span><span></span></div>
      ${filtered.map(doc => `
        <div class="doc-table-row" data-doc-id="${doc.id}">
          <span class="doc-cell-name"><span class="doc-cell-icon">${typeIcon(doc.file_type)}</span><span title="${escapeHtml(doc.filename)}">${escapeHtml(doc.filename)}</span></span>
          <span class="doc-cell-type">${doc.file_type.toUpperCase()}</span>
          <span class="doc-cell-size">${formatSize(doc.file_size)}</span>
          <span class="doc-cell-status">${statusBadge(doc.status)}</span>
          <span class="doc-cell-date">${timeAgo(doc.created_at)}</span>
          <span class="doc-cell-actions"><button class="btn-icon-only" data-delete="${doc.id}" title="Delete document" aria-label="Delete ${escapeHtml(doc.filename)}">🗑</button></span>
        </div>
      `).join('')}
    </div>`;
    listEl.querySelectorAll('[data-delete]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.dataset.delete;
        const doc = allDocs.find(d => d.id === id);
        const confirmed = await showConfirm({ title: 'Delete document?', message: `This will permanently remove "${doc?.filename || 'this document'}" and its associated data.`, confirmLabel: 'Delete', cancelLabel: 'Cancel', variant: 'danger' });
        if (!confirmed) return;
        try { await apiFetch(`/documents/${id}`, { method: 'DELETE' }); if (activePolls.has(id)) { clearInterval(activePolls.get(id)); activePolls.delete(id); } allDocs = allDocs.filter(d => d.id !== id); readyDocs = allDocs.filter(d => d.status === 'ready'); docsCache = allDocs; docsCacheTime = Date.now(); renderDocList(); showToast('Document deleted', 'success'); } catch { showToast('Failed to delete document', 'error'); }
      });
    });
    filtered.forEach(doc => { if (doc.status === 'processing' || doc.status === 'uploaded') startPolling(doc.id); });
  }

  async function loadDocs() {
    try { const data = await apiFetch('/documents'); const documents = data.documents || []; allDocs = documents; readyDocs = documents.filter(d => d.status === 'ready'); reviewDocs = readyDocs; docsCache = documents; docsCacheTime = Date.now(); renderDocList(); } catch (err) { listEl.innerHTML = `<div class="dash-empty"><div class="dash-empty-icon">⚠️</div><div class="dash-empty-title">Failed to load documents</div><div class="dash-empty-desc">${escapeHtml(err.message)}</div></div>`; }
  }

  function startPolling(docId) {
    if (activePolls.has(docId)) return;
    let pollCount = 0;
    const MAX_POLLS = 150; // 5 minutes at 2s intervals
    const interval = setInterval(async () => {
      pollCount++;
      try {
        const { document: doc } = await apiFetch(`/documents/${docId}`);
        if (doc.status === 'ready' || doc.status === 'failed') {
          clearInterval(interval);
          activePolls.delete(docId);
          showToast(doc.status === 'ready' ? `${doc.filename} is ready` : `${doc.filename} processing failed`, doc.status === 'ready' ? 'success' : 'error');
          await loadDocs();
        } else if (pollCount >= MAX_POLLS) {
          // Safety: stop polling after 5 minutes
          clearInterval(interval);
          activePolls.delete(docId);
          showToast('Document processing is taking longer than expected. It will be ready shortly.', 'warning');
          await loadDocs();
        }
      } catch {
        clearInterval(interval);
        activePolls.delete(docId);
      }
    }, 2000);
    activePolls.set(docId, interval);
  }

  let searchTimer;
  searchInput?.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { docSearchQuery = searchInput.value.trim(); renderDocList(); }, 200); });
  filterStatus?.addEventListener('change', () => { docFilterStatus = filterStatus.value; renderDocList(); });
  filterType?.addEventListener('change', () => { docFilterType = filterType.value; renderDocList(); });
  sortSelect?.addEventListener('change', () => { docSortKey = sortSelect.value; renderDocList(); });

  // Upload
  const browseBtn = document.getElementById('browse-files-btn');
  if (browseBtn && fileInput) browseBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fileInput.click(); });
  if (fileInput) fileInput.addEventListener('change', () => { if (fileInput.files.length) handleUpload(fileInput.files[0]); fileInput.value = ''; });
  if (zone && fileInput) {
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('drag-over'); if (e.dataTransfer.files.length) handleUpload(e.dataTransfer.files[0]); });
  }

  async function handleUpload(file) {
    statusEl.hidden = false;
    statusEl.className = 'upload-status status-processing';
    statusEl.innerHTML = `<span class="spinner-sm"></span> Uploading ${escapeHtml(file.name)}...`;
    const formData = new FormData(); formData.append('file', file);
    try {
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      const res = await fetch(`${API_BASE}/documents/upload`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData });
      const ct = res.headers.get('content-type') || '';
      let data; if (ct.includes('application/json')) { data = await res.json(); } else { const text = await res.text(); try { data = JSON.parse(text); } catch { data = { error: text || `Upload failed (${res.status})` }; } }
      if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
      showToast(`${file.name} uploaded successfully`, 'success');
      statusEl.className = 'upload-status status-success';
      statusEl.innerHTML = `✓ Uploaded — processing document...`;
      await loadDocs(); startPolling(data.document.id);
    } catch (err) {
      showToast(`Upload failed: ${err.message}`, 'error');
      statusEl.className = 'upload-status status-failed';
      statusEl.innerHTML = `⚠ ${escapeHtml(err.message)}`;
    }
  }
  renderDocList();
}

// ══════════════════════════════════════════════════════════════
// ASK AI PAGE
// ══════════════════════════════════════════════════════════════
function renderChatPage() {
  return `
    <div class="page-chat">
      <div id="chat-panel-overlay" class="chat-panel-overlay"></div>
      <div class="page-header"><div><h1>Ask AI</h1><p>Search and understand your documents.</p></div><button class="chat-history-btn" id="chat-history-btn" aria-label="Toggle conversations">💬 History</button></div>
      <div class="chat-workspace">
        <div class="chat-left" id="chat-left-panel">
          <div class="chat-panel-section">
            <div class="chat-panel-label">Search across</div>
            <input type="text" id="chat-doc-search" class="chat-doc-search-input" placeholder="Filter documents..." aria-label="Filter documents" />
            <select id="chat-doc-select" class="chat-select" aria-label="Select a document"><option value="">All documents</option></select>
            <div id="doc-info-card" class="chat-doc-info" hidden>
              <div class="chat-doc-info-icon" id="doc-info-icon">📄</div>
              <div><div class="chat-doc-info-name" id="doc-info-name"></div><div class="chat-doc-info-meta" id="doc-info-meta"></div></div>
            </div>
          </div>
          <div class="chat-panel-section" id="extract-panel" hidden>
            <div class="chat-panel-label">Extract information</div>
            <div class="chat-extract-controls">
              <select id="extract-type" class="chat-select" aria-label="Extraction type"><option value="invoice">📄 Invoice</option><option value="general">📋 General Document</option></select>
              <button id="extract-btn" class="btn btn-secondary btn-sm">Extract</button>
            </div>
            <div id="extract-result" class="chat-extract-result" hidden></div>
          </div>
          <div class="chat-panel-section" id="sources-panel" hidden>
            <div class="chat-panel-label">Sources</div>
            <div id="sources-list" class="chat-sources-list"></div>
          </div>
          <div class="chat-panel-section">
            <div class="chat-panel-label">Conversations</div>
            <div id="conv-list" class="chat-conv-list"><div class="chat-conv-empty">No conversations yet</div></div>
            <button id="clear-conv-btn" class="btn btn-secondary btn-sm" style="width:100%;margin-top:var(--sp-2)" hidden>New chat</button>
          </div>
        </div>
        <div class="chat-right">
          <div id="chat-messages" class="chat-messages">
            <div class="chat-empty" id="chat-empty">
              <div class="chat-empty-icon">✦</div>
              <div class="chat-empty-title">Ask anything across your documents</div>
              <div class="chat-empty-desc" id="chat-empty-desc">DocuQuery will search all your uploaded documents to find the answer.</div>
              <div class="chat-suggestions" id="suggestion-chips">
                <button class="chat-sug-chip" data-q="What is the payment deadline?">What is the payment deadline?</button>
                <button class="chat-sug-chip" data-q="Which vendor has the lowest price?">Which vendor has the lowest price?</button>
                <button class="chat-sug-chip" data-q="What are the termination conditions?">What are the termination conditions?</button>
                <button class="chat-sug-chip" data-q="What is the warranty period?">What is the warranty period?</button>
              </div>
            </div>
          </div>
          <div class="chat-input-area">
            <div id="conv-indicator" class="chat-conv-indicator" hidden>Continuing conversation</div>
            <div class="chat-input-wrap">
              <textarea id="chat-input" class="chat-input" placeholder="Ask anything across your documents..." rows="1" aria-label="Ask a question"></textarea>
              <button id="chat-send" class="chat-send" aria-label="Send message">↑</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function initChatPage() {
  const chatMessages = document.getElementById('chat-messages');
  const chatInput = document.getElementById('chat-input');
  const chatSend = document.getElementById('chat-send');
  const docSelect = document.getElementById('chat-doc-select');
  const suggestionChips = document.getElementById('suggestion-chips');
  const docInfoCard = document.getElementById('doc-info-card');
  const docInfoIcon = document.getElementById('doc-info-icon');
  const docInfoName = document.getElementById('doc-info-name');
  const docInfoMeta = document.getElementById('doc-info-meta');
  const sourcesPanel = document.getElementById('sources-panel');
  const sourcesList = document.getElementById('sources-list');
  const convList = document.getElementById('conv-list');
  const convIndicator = document.getElementById('conv-indicator');
  const clearConvBtn = document.getElementById('clear-conv-btn');
  const chatEmptyDesc = document.getElementById('chat-empty-desc');
  const extractPanel = document.getElementById('extract-panel');
  const extractType = document.getElementById('extract-type');
  const extractBtn = document.getElementById('extract-btn');
  const extractResult = document.getElementById('extract-result');

  docSelect.innerHTML = '<option value="">All documents</option>';
  readyDocs.forEach(doc => { const opt = document.createElement('option'); opt.value = doc.id; opt.textContent = `${typeIcon(doc.file_type)} ${doc.filename}`; docSelect.appendChild(opt); });

  // Document search/filter input
  const docSearchInput = document.getElementById('chat-doc-search');
  docSearchInput?.addEventListener('input', () => {
    const q = docSearchInput.value.trim().toLowerCase();
    const currentVal = docSelect.value;
    docSelect.innerHTML = '<option value="">All documents</option>';
    readyDocs.forEach(doc => {
      if (!q || doc.filename.toLowerCase().includes(q)) {
        const opt = document.createElement('option');
        opt.value = doc.id;
        opt.textContent = `${typeIcon(doc.file_type)} ${doc.filename}`;
        docSelect.appendChild(opt);
      }
    });
    // Preserve selection if still in filtered list
    if (currentVal && docSelect.querySelector(`option[value="${currentVal}"]`)) {
      docSelect.value = currentVal;
    } else {
      docSelect.value = '';
      selectedDocId = null;
    }
  });

  loadConversations();

  extractBtn?.addEventListener('click', async () => { if (!selectedDocId) { showToast('Select a document first', 'warning'); return; } extractBtn.disabled = true; extractBtn.textContent = 'Extracting...'; try { const data = await apiFetch(`/documents/${selectedDocId}/extract`, { method: 'POST', body: JSON.stringify({ type: extractType.value }) }); renderExtractResult(extractResult, data.extraction, data.sources); extractResult.hidden = false; showToast('Extraction completed', 'success'); } catch (err) { showToast(`Extraction failed: ${err.message}`, 'error'); } finally { extractBtn.disabled = false; extractBtn.textContent = 'Extract'; } });

  docSelect?.addEventListener('change', () => {
    selectedDocId = docSelect.value || null;
    const doc = readyDocs.find(d => d.id === selectedDocId);
    if (doc) { docInfoCard.hidden = false; docInfoIcon.textContent = typeIcon(doc.file_type); docInfoName.textContent = doc.filename; docInfoMeta.textContent = `${formatSize(doc.file_size)} · ${formatDate(doc.created_at)}`; extractPanel.hidden = false; chatEmptyDesc.textContent = `Ask anything about "${doc.filename}".`; }
    else { docInfoCard.hidden = true; extractPanel.hidden = true; extractResult.hidden = true; chatEmptyDesc.textContent = 'DocuQuery will search all your uploaded documents to find the answer.'; }
    currentConversationId = null; convIndicator.hidden = true; clearConvBtn.hidden = true; currentSources = [];
  });

  suggestionChips?.addEventListener('click', (e) => { const chip = e.target.closest('.chat-sug-chip'); if (chip) { chatInput.value = chip.dataset.q; chatInput.focus(); sendMessage(); } });
  clearConvBtn?.addEventListener('click', () => { currentConversationId = null; convIndicator.hidden = true; clearConvBtn.hidden = true; chatMessages.innerHTML = `<div class="chat-empty" id="chat-empty"><div class="chat-empty-icon">✦</div><div class="chat-empty-title">Ask anything across your documents</div><div class="chat-empty-desc" id="chat-empty-desc">DocuQuery will search all your uploaded documents to find the answer.</div><div class="chat-suggestions" id="suggestion-chips"><button class="chat-sug-chip" data-q="What is the payment deadline?">What is the payment deadline?</button><button class="chat-sug-chip" data-q="Which vendor has the lowest price?">Which vendor has the lowest price?</button><button class="chat-sug-chip" data-q="What are the termination conditions?">What are the termination conditions?</button><button class="chat-sug-chip" data-q="What is the warranty period?">What is the warranty period?</button></div></div>`; const chips = chatMessages.querySelector('.chat-suggestions'); chips?.addEventListener('click', (e) => { const chip = e.target.closest('.chat-sug-chip'); if (chip) { chatInput.value = chip.dataset.q; chatInput.focus(); sendMessage(); } }); });

  document.getElementById('chat-history-btn')?.addEventListener('click', () => {
    const leftPanel = document.getElementById('chat-left-panel');
    const btn = document.getElementById('chat-history-btn');
    const overlay = document.getElementById('chat-panel-overlay');
    if (leftPanel && btn) {
      leftPanel.classList.toggle('open');
      btn.classList.toggle('active');
      if (overlay) overlay.classList.toggle('open');
    }
  });
  document.getElementById('chat-panel-overlay')?.addEventListener('click', () => {
    document.getElementById('chat-left-panel')?.classList.remove('open');
    document.getElementById('chat-history-btn')?.classList.remove('active');
    document.getElementById('chat-panel-overlay')?.classList.remove('open');
  });

  chatSend?.addEventListener('click', sendMessage);
  chatInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });

  async function sendMessage() {
    const message = chatInput.value.trim();
    if (!message) return;
    if (chatSend.disabled) return;
    chatInput.value = ''; chatInput.style.height = 'auto'; chatSend.disabled = true;
    const emptyEl = document.getElementById('chat-empty'); if (emptyEl) emptyEl.remove();

    const userDiv = document.createElement('div'); userDiv.className = 'chat-msg chat-user'; userDiv.innerHTML = `<div class="chat-msg-content">${escapeHtml(message)}</div><div class="chat-msg-time">${timeAgo(new Date().toISOString())}</div>`; chatMessages.appendChild(userDiv);
    const typingDiv = document.createElement('div'); typingDiv.className = 'chat-msg chat-assistant'; typingDiv.innerHTML = `<div class="chat-typing"><span></span><span></span><span></span></div>`; chatMessages.appendChild(typingDiv); chatMessages.scrollTop = chatMessages.scrollHeight;

    // Build request body — document_id is optional for global search
    const body = { message, conversation_id: currentConversationId || undefined };
    if (selectedDocId) body.document_id = selectedDocId;

    try {
      const data = await apiFetch('/chat', { method: 'POST', body: JSON.stringify(body) });
      currentConversationId = data.conversation_id; typingDiv.remove();
      const assistantDiv = document.createElement('div'); assistantDiv.className = 'chat-msg chat-assistant';
      // Format answer with Markdown rendering
      const answerHtml = renderMarkdown(data.answer);
      let sourcesHtml = '';
      if (data.sources?.length) {
        currentSources = data.sources;
        sourcesPanel.hidden = false;
        // Group sources by document
        const byDoc = {};
        data.sources.forEach((s, i) => {
          const key = s.filename || s.document_id || 'Unknown';
          if (!byDoc[key]) byDoc[key] = [];
          byDoc[key].push({ ...s, _idx: i + 1 });
        });
        sourcesList.innerHTML = Object.entries(byDoc).map(([docName, srcs]) => {
          const srcItems = srcs.map(s => {
            const pageInfo = s.page_number ? ` — Page ${s.page_number}` : '';
            return `<div class="chat-source-item"><span class="chat-source-num">Source ${s._idx}</span>${pageInfo} <span class="chat-source-sim">${Math.round(s.similarity * 100)}%</span><div class="chat-source-excerpt">${escapeHtml(s.content).substring(0, 200)}...</div></div>`;
          }).join('');
          return `<div class="chat-source-doc"><div class="chat-source-doc-name">${typeIcon('pdf')} ${escapeHtml(docName)}</div>${srcItems}</div>`;
        }).join('');
        // Inline sources below the answer — compact list with excerpts
        sourcesHtml = `<div class="chat-msg-sources"><div class="chat-msg-sources-title">Sources</div>${data.sources.map((s, i) => {
          const pageInfo = s.page_number ? ` · Page ${s.page_number}` : '';
          const excerpt = escapeHtml((s.content || '').substring(0, 120));
          return `<div class="chat-src-row"><span class="source-ref">${i + 1}</span> <span class="chat-src-file">${escapeHtml(s.filename || 'Unknown')}${pageInfo}</span>${excerpt ? `<div class="chat-src-excerpt">\u201c${excerpt}\u2026\u201d</div>` : ''}</div>`;
        }).join('')}</div>`;
      }
      assistantDiv.innerHTML = `<div class="chat-msg-content">${answerHtml}${sourcesHtml}</div><div class="chat-msg-time">${timeAgo(new Date().toISOString())}</div>`;
      chatMessages.appendChild(assistantDiv);
      convIndicator.hidden = false; clearConvBtn.hidden = false; loadConversations();
    } catch (err) { typingDiv.remove(); const errDiv = document.createElement('div'); errDiv.className = 'chat-msg chat-assistant chat-error'; errDiv.innerHTML = `<div class="chat-msg-content">⚠️ ${escapeHtml(err.message)}</div>`; chatMessages.appendChild(errDiv); }
    chatSend.disabled = false;
  }

  async function loadConversations() {
    try { const data = await apiFetch('/chat/conversations'); conversationList = data.conversations || []; if (!convList) return; if (!conversationList.length) { convList.innerHTML = '<div class="chat-conv-empty">No conversations yet</div>'; return; }
      convList.innerHTML = conversationList.map(c => `<button class="chat-conv-item ${c.id === currentConversationId ? 'active' : ''}" data-conv="${c.id}"><div class="chat-conv-title">${escapeHtml(c.title || 'Untitled')}</div><div class="chat-conv-time">${timeAgo(c.created_at)}</div></button>`).join('');
      convList.querySelectorAll('.chat-conv-item').forEach(btn => { btn.addEventListener('click', async () => { const convId = btn.dataset.conv; currentConversationId = convId; convIndicator.hidden = false; clearConvBtn.hidden = false; try { const data = await apiFetch(`/chat/conversations/${convId}`); chatMessages.innerHTML = ''; (data.messages || []).forEach(msg => { const div = document.createElement('div'); div.className = `chat-msg chat-${msg.role}`;          const renderedContent = msg.role === 'assistant' ? renderMarkdown(msg.content) : `<p>${escapeHtml(msg.content)}</p>`;
          div.innerHTML = `<div class="chat-msg-content">${renderedContent}</div><div class="chat-msg-time">${timeAgo(msg.created_at)}</div>`; chatMessages.appendChild(div); }); chatMessages.scrollTop = chatMessages.scrollHeight; } catch { showToast('Failed to load conversation', 'error'); } }); });
    } catch { /* silent */ }
  }

  function renderExtractResult(el, extraction, sources) {
    const typeLabel = extraction.type === 'invoice' ? 'Invoice' : 'Document';
    let fields = '';
    if (extraction.type === 'invoice') { const fm = [['Vendor', extraction.vendor], ['Invoice Number', extraction.invoiceNumber], ['Amount', extraction.amount != null ? `$${Number(extraction.amount).toLocaleString()}` : null], ['Due Date', extraction.dueDate], ['Tax', extraction.tax != null ? `$${Number(extraction.tax).toLocaleString()}` : null]]; fields = fm.map(([l, v]) => `<div class="extract-field"><div class="extract-label">${l}</div><div class="extract-value">${v != null ? escapeHtml(String(v)) : '<span class="not-found">Not found</span>'}</div></div>`).join(''); }
    else { const fm = [['Title', extraction.title], ['Type', extraction.documentType], ['Date', extraction.date], ['Organization', extraction.organization], ['Summary', extraction.summary]]; fields = fm.map(([l, v]) => `<div class="extract-field"><div class="extract-label">${l}</div><div class="extract-value">${v != null ? escapeHtml(String(v)) : '<span class="not-found">Not found</span>'}</div></div>`).join(''); }
    el.innerHTML = `<div class="extract-header">${typeLabel} Information</div><div class="extract-body">${fields}</div>${sources?.length ? `<div class="extract-sources"><div class="extract-sources-title">Sources</div>${sources.map((s, i) => `<div class="chat-source-card"><div class="chat-source-header"><span class="chat-source-num">Source ${i + 1}</span><span class="chat-source-sim">${Math.round(s.similarity * 100)}%</span></div><div class="chat-source-excerpt">${escapeHtml(s.content).substring(0, 200)}...</div></div>`).join('')}</div>` : ''}`; el.hidden = false;
  }
}

// ══════════════════════════════════════════════════════════════
// COMPARE PAGE
// ══════════════════════════════════════════════════════════════
function renderComparePage() {
  return `
    <div class="page-compare">
      <div class="page-header"><div><h1>Compare documents</h1><p>Understand the differences between two documents.</p></div></div>
      <div class="compare-selectors">
        <div class="compare-doc-col">
          <label class="compare-label" for="compare-doc-a">Document A</label>
          <select id="compare-doc-a" class="chat-select" aria-label="Select Document A"><option value="">— Select Document A —</option></select>
          <div id="compare-info-a" class="chat-doc-info" hidden></div>
        </div>
        <div class="compare-vs">vs</div>
        <div class="compare-doc-col">
          <label class="compare-label" for="compare-doc-b">Document B</label>
          <select id="compare-doc-b" class="chat-select" aria-label="Select Document B"><option value="">— Select Document B —</option></select>
          <div id="compare-info-b" class="chat-doc-info" hidden></div>
        </div>
      </div>
      <div class="compare-type-row">
        <label class="compare-label" for="compare-type">Comparison type</label>
        <select id="compare-type" class="chat-select" aria-label="Comparison type"><option value="general">General Comparison</option><option value="vendor_proposal">Vendor Proposal</option></select>
      </div>
      <div class="compare-actions"><button id="compare-btn" class="btn btn-primary" disabled>Compare documents</button></div>
      <div id="compare-result" class="compare-result" hidden></div>
    </div>
  `;
}

function initComparePage() {
  const docA = document.getElementById('compare-doc-a');
  const docB = document.getElementById('compare-doc-b');
  const compareType = document.getElementById('compare-type');
  const compareBtn = document.getElementById('compare-btn');
  const compareResult = document.getElementById('compare-result');
  const infoA = document.getElementById('compare-info-a');
  const infoB = document.getElementById('compare-info-b');
  [docA, docB].forEach(sel => { sel.innerHTML = '<option value="">— Select —</option>'; readyDocs.forEach(doc => { const opt = document.createElement('option'); opt.value = doc.id; opt.textContent = `${typeIcon(doc.file_type)} ${doc.filename}`; sel.appendChild(opt); }); });
  function updateBtn() { const same = docA.value && docA.value === docB.value; compareBtn.disabled = !docA.value || !docB.value || same; }
  function showInfo(sel, infoEl) { const doc = readyDocs.find(d => d.id === sel.value); if (doc && infoEl) { infoEl.hidden = false; infoEl.innerHTML = `<div class="chat-doc-info-icon">${typeIcon(doc.file_type)}</div><div><div class="chat-doc-info-name">${escapeHtml(doc.filename)}</div><div class="chat-doc-info-meta">${formatSize(doc.file_size)} · ${formatDate(doc.created_at)}</div></div>`; } else if (infoEl) infoEl.hidden = true; }
  docA?.addEventListener('change', () => { updateBtn(); showInfo(docA, infoA); });
  docB?.addEventListener('change', () => { updateBtn(); showInfo(docB, infoB); });
  compareBtn?.addEventListener('click', async () => {
    if (!docA.value || !docB.value) return; compareBtn.disabled = true; compareBtn.textContent = 'Comparing...';
    try { const data = await apiFetch('/documents/compare', { method: 'POST', body: JSON.stringify({ documentA: docA.value, documentB: docB.value, type: compareType.value }) }); renderComparisonResult(compareResult, data); compareResult.hidden = false; showToast('Comparison completed', 'success'); } catch (err) { showToast(`Comparison failed: ${err.message}`, 'error'); } finally { compareBtn.disabled = false; compareBtn.textContent = 'Compare documents'; }
  });
}

function renderComparisonResult(el, data) {
  const { comparison, sources } = data;
  const docAName = sources?.A?.[0]?.document_name || 'Document A';
  const docBName = sources?.B?.[0]?.document_name || 'Document B';
  let rows = '';
  if (comparison.comparison) { rows = (comparison.comparison || []).map(row => `<tr><td class="cmp-cat">${escapeHtml(row.category)}</td><td class="cmp-val ${row.winner === 'A' ? 'cmp-winner' : ''}">${escapeHtml(row.documentA || 'Not found')}</td><td class="cmp-val ${row.winner === 'B' ? 'cmp-winner' : ''}">${escapeHtml(row.documentB || 'Not found')}</td></tr>`).join(''); }
  else { const fields = ['price', 'warranty', 'deliveryTime', 'supportLevel', 'requirements']; rows = fields.map(f => { const vA = comparison[f]?.A || comparison[`${f}_a`] || null; const vB = comparison[f]?.B || comparison[`${f}_b`] || null; const w = comparison[f]?.winner || null; const label = f.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase()); if (!vA && !vB) return ''; return `<tr><td class="cmp-cat">${escapeHtml(label)}</td><td class="cmp-val ${w === 'A' ? 'cmp-winner' : ''}">${vA ? escapeHtml(String(vA)) : '<span class="not-found">Not found</span>'}</td><td class="cmp-val ${w === 'B' ? 'cmp-winner' : ''}">${vB ? escapeHtml(String(vB)) : '<span class="not-found">Not found</span>'}</td></tr>`; }).join(''); }
  el.innerHTML = `<div class="cmp-header">Comparison Result</div><div class="cmp-table-wrap"><table class="cmp-table"><thead><tr><th>Category</th><th>${escapeHtml(docAName)}</th><th>${escapeHtml(docBName)}</th></tr></thead><tbody>${rows}</tbody></table></div>${comparison.recommendation ? `<div class="cmp-recommendation"><div class="cmp-rec-label">Recommendation</div><div class="cmp-rec-text">${escapeHtml(comparison.recommendation)}</div></div>` : ''}${sources ? renderCompareSources(sources) : ''}`;
}

function renderCompareSources(sources) {
  const sections = [];
  if (sources.A?.length) sections.push(`<div class="cmp-sources-section"><div class="cmp-sources-title">Document A Sources</div>${sources.A.map((s, i) => `<div class="chat-source-card"><div class="chat-source-header"><span class="chat-source-num">Source ${i + 1}</span><span class="chat-source-sim">${Math.round(s.similarity * 100)}%</span></div><div class="chat-source-excerpt">${escapeHtml(s.content).substring(0, 200)}...</div></div>`).join('')}</div>`);
  if (sources.B?.length) sections.push(`<div class="cmp-sources-section"><div class="cmp-sources-title">Document B Sources</div>${sources.B.map((s, i) => `<div class="chat-source-card"><div class="chat-source-header"><span class="chat-source-num">Source ${i + 1}</span><span class="chat-source-sim">${Math.round(s.similarity * 100)}%</span></div><div class="chat-source-excerpt">${escapeHtml(s.content).substring(0, 200)}...</div></div>`).join('')}</div>`);
  return sections.length ? `<div class="cmp-sources">${sections.join('')}</div>` : '';
}

// ══════════════════════════════════════════════════════════════
// REVIEW PAGE
// ══════════════════════════════════════════════════════════════
function renderReviewPage() {
  return `
    <div class="page-review">
      <div class="page-header"><div><h1>Review document</h1><p>Identify risks, concerns and missing information.</p></div></div>
      <div class="review-controls">
        <div class="review-selector">
          <label class="compare-label" for="review-doc-select">Document</label>
          <select id="review-doc-select" class="chat-select" aria-label="Select document for review"><option value="">— Select a document —</option></select>
        </div>
        <div class="review-selector">
          <label class="compare-label" for="review-type">Review type</label>
          <select id="review-type" class="chat-select" aria-label="Review type"><option value="vendor_proposal">Vendor Proposal</option><option value="contract">Contract</option><option value="invoice">Invoice</option><option value="policy">Policy</option><option value="general">General Review</option></select>
        </div>
        <div class="review-actions"><button id="review-btn" class="btn btn-primary" disabled>Run review</button></div>
      </div>
      <div id="review-result" class="review-result" hidden></div>
    </div>
  `;
}

function initReviewPage() {
  const docSelect = document.getElementById('review-doc-select');
  const reviewType = document.getElementById('review-type');
  const reviewBtn = document.getElementById('review-btn');
  const reviewResult = document.getElementById('review-result');
  docSelect.innerHTML = '<option value="">— Select a document —</option>';
  readyDocs.forEach(doc => { const opt = document.createElement('option'); opt.value = doc.id; opt.textContent = `${typeIcon(doc.file_type)} ${doc.filename}`; docSelect.appendChild(opt); });
  docSelect?.addEventListener('change', () => { reviewBtn.disabled = !docSelect.value; });
  reviewBtn?.addEventListener('click', async () => {
    if (!docSelect.value) return;
    reviewBtn.disabled = true;
    reviewBtn.textContent = 'Reviewing...';
    reviewResult.hidden = false;
    reviewResult.innerHTML = `<div class="review-loading"><div class="spinner"></div><div class="review-loading-text">Analyzing document...</div><div class="review-loading-sub">This may take a moment while the AI reviews your document.</div></div>`;
    try {
      const data = await apiFetch(`/documents/${docSelect.value}/review`, { method: 'POST', body: JSON.stringify({ type: reviewType.value }) });
      renderReviewResult(reviewResult, data);
      showToast('Review completed', 'success');
    } catch (err) {
      reviewResult.innerHTML = `<div class="review-error"><div class="review-error-icon">⚠️</div><div class="review-error-title">Review couldn't be completed</div><div class="review-error-desc">${escapeHtml(err.message)}</div><button class="btn btn-secondary btn-sm" onclick="document.getElementById('review-btn')?.click()" style="margin-top:var(--sp-4)">Try again</button></div>`;
      showToast(`Review failed: ${err.message}`, 'error');
    } finally {
      reviewBtn.disabled = false;
      reviewBtn.textContent = 'Run review';
    }
  });
}

function renderReviewResult(el, data) {
  const { review, sources, document: doc } = data;
  const result = review.result || review;
  const typeLabels = { vendor_proposal: 'Vendor Proposal Review', contract: 'Contract Review', invoice: 'Invoice Review', policy: 'Policy Review', general: 'General Review' };
  const riskConfig = {
    low: { color: 'badge-success', label: 'Low Risk', icon: '🟢' },
    medium: { color: 'badge-pending', label: 'Medium Risk', icon: '🟡' },
    high: { color: 'badge-failed', label: 'High Risk', icon: '🔴' },
  };
  const risk = riskConfig[result.riskLevel] || { color: '', label: 'Unknown', icon: '⚪' };

  // Count findings by status
  const findings = result.findings || [];
  const passCount = findings.filter(f => f.status === 'pass').length;
  const concernCount = findings.filter(f => f.status === 'concern').length;
  const missingCount = findings.filter(f => f.status === 'missing').length;

  // Group findings by status
  const concernFindings = findings.filter(f => f.status === 'concern');
  const missingFindings = findings.filter(f => f.status === 'missing');
  const passFindings = findings.filter(f => f.status === 'pass');

  const findingsIcons = { pass: '✓', concern: '⚠', missing: '○' };
  const findingsClasses = { pass: 'finding-pass', concern: 'finding-concern', missing: 'finding-missing' };
  const findingsLabels = { pass: 'Pass', concern: 'Concern', missing: 'Missing' };
  const findingsColors = { pass: 'var(--success)', concern: 'var(--warning)', missing: 'var(--text-4)' };

  function renderFinding(f) {
    const statusIcon = findingsIcons[f.status] || '•';
    const statusClass = findingsClasses[f.status] || '';
    return `
      <div class="review-finding-card ${statusClass}">
        <div class="review-finding-badge" style="background:${findingsColors[f.status]}20;color:${findingsColors[f.status]}">${statusIcon} ${findingsLabels[f.status] || f.status}</div>
        <h4 class="review-finding-title">${escapeHtml(f.criterion)}</h4>
        <p class="review-finding-text">${escapeHtml(f.finding)}</p>
        ${f.source ? `<div class="review-finding-source">📄 ${escapeHtml(f.source)}</div>` : ''}
      </div>
    `;
  }

  // Findings overview stats
  const overviewStats = [];
  if (concernCount > 0) overviewStats.push(`<div class="review-stat review-stat-concern"><span class="review-stat-count">${concernCount}</span><span class="review-stat-label">Concern${concernCount !== 1 ? 's' : ''}</span></div>`);
  if (missingCount > 0) overviewStats.push(`<div class="review-stat review-stat-missing"><span class="review-stat-count">${missingCount}</span><span class="review-stat-label">Missing</span></div>`);
  if (passCount > 0) overviewStats.push(`<div class="review-stat review-stat-pass"><span class="review-stat-count">${passCount}</span><span class="review-stat-label">Pass${passCount !== 1 ? 'es' : ''}</span></div>`);

  el.innerHTML = `
    <!-- Review Header -->
    <div class="review-result-header">
      <div class="review-result-header-left">
        <div class="review-result-type">${escapeHtml(typeLabels[result.reviewType] || 'Review')}</div>
        ${doc ? `<div class="review-result-doc">📄 ${escapeHtml(doc.filename || '')}</div>` : ''}
      </div>
      <div class="review-result-header-right">
        <span class="badge ${risk.color}">${risk.icon} ${risk.label}</span>
        <span class="review-result-status">Review Complete</span>
      </div>
    </div>

    <div class="review-result-body">
      <!-- Executive Summary -->
      ${result.recommendation ? `
        <div class="review-summary-card">
          <div class="review-summary-label">Review Summary</div>
          <p class="review-summary-text">${escapeHtml(result.recommendation)}</p>
        </div>
      ` : ''}

      <!-- Findings Overview -->
      ${overviewStats.length > 0 ? `
        <div class="review-overview">
          <div class="review-overview-title">Findings Overview</div>
          <div class="review-overview-stats">${overviewStats.join('')}</div>
        </div>
      ` : ''}

      <!-- Concern Findings -->
      ${concernFindings.length > 0 ? `
        <div class="review-section">
          <div class="review-section-title review-section-concern">⚠ Concerns (${concernFindings.length})</div>
          <div class="review-findings-list">${concernFindings.map(renderFinding).join('')}</div>
        </div>
      ` : ''}

      <!-- Missing Information -->
      ${missingFindings.length > 0 ? `
        <div class="review-section">
          <div class="review-section-title review-section-missing">○ Missing Information (${missingFindings.length})</div>
          <div class="review-findings-list">${missingFindings.map(renderFinding).join('')}</div>
        </div>
      ` : ''}

      <!-- Passing Findings -->
      ${passFindings.length > 0 ? `
        <div class="review-section">
          <div class="review-section-title review-section-pass">✓ Passed (${passFindings.length})</div>
          <div class="review-findings-list">${passFindings.map(renderFinding).join('')}</div>
        </div>
      ` : ''}

      ${findings.length === 0 ? `<div class="review-empty"><div class="review-empty-icon">📋</div><div class="review-empty-text">No findings were identified.</div></div>` : ''}

      <!-- Warnings -->
      ${(result.warnings || []).length > 0 ? `
        <div class="review-section">
          <div class="review-section-title">Warnings</div>
          <ul class="review-list">${result.warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
        </div>
      ` : ''}

      <!-- Missing Information List -->
      ${(result.missingInformation || []).length > 0 ? `
        <div class="review-section">
          <div class="review-section-title">Additional Missing Information</div>
          <ul class="review-list">${result.missingInformation.map(m => `<li>${escapeHtml(m)}</li>`).join('')}</ul>
        </div>
      ` : ''}
    </div>

    <!-- Sources -->
    ${sources?.length ? `
      <div class="review-sources">
        <div class="review-section-title">Sources</div>
        <div class="review-sources-list">
          ${sources.map((s, i) => `
            <div class="review-source-card">
              <div class="review-source-header">
                <span class="review-source-num">Source ${i + 1}</span>
                ${s.page_number ? `<span class="review-source-page">Page ${s.page_number}</span>` : ''}
                <span class="review-source-sim">${Math.round((s.similarity || 0) * 100)}% relevant</span>
              </div>
              <div class="review-source-excerpt">${escapeHtml(s.content).substring(0, 250)}${s.content.length > 250 ? '...' : ''}</div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

// ══════════════════════════════════════════════════════════════
// MAIN RENDER FUNCTION
// ══════════════════════════════════════════════════════════════
export async function renderDashboard() {
  // ── Prevent concurrent calls (init + onAuthStateChange race) ─
  if (_dashLoading) {
    _dashLoading.abort(); // cancel the previous in-flight call
  }
  const controller = new AbortController();
  _dashLoading = controller;

  const myGeneration = ++renderGeneration;
  const app = document.getElementById('app');

  // ── Clear state ──────────────────────────────────────────────
  activePolls.forEach(i => clearInterval(i)); activePolls.clear();
  currentConversationId = null; selectedDocId = null; currentSources = [];
  conversationList = [];

  // ── Fix 1: Cache user object ─────────────────────────────────
  console.log('[NAV] cachedUser:', cachedUser ? 'HIT' : 'MISS — fetching');
  if (!cachedUser) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      cachedUser = user;
      console.log('[NAV] getUser() called, user:', user?.email);
    } catch { cachedUser = null; }
  }
  if (myGeneration !== renderGeneration) return;

  // ── Fix 3: Skip fetch for pages that don't need fresh docs ──
  const needsFreshDocs = currentPage === 'documents' || currentPage === 'dashboard';
  const cacheAge = docsCache ? Date.now() - docsCacheTime : Infinity;
  console.log('[NAV] page:', currentPage, '| needsFreshDocs:', needsFreshDocs, '| cacheAge:', Math.round(cacheAge) + 'ms', '| hasCache:', !!docsCache);

  if (needsFreshDocs) {
    let docs = [];
    try { const data = await apiFetch('/documents'); docs = data.documents || []; }
    catch { docs = []; }
    if (myGeneration !== renderGeneration) return;
    docsCache = docs;
    docsCacheTime = Date.now();
    allDocs = docs;
    readyDocs = docs.filter(d => d.status === 'ready');
    console.log('[NAV] fetched fresh docs:', docs.length);
  }
  // For other pages: use cached docs immediately (fast), revalidate in background
  else {
    if (docsCache && (Date.now() - docsCacheTime) < DOCS_CACHE_MS) {
      // Cache is fresh — use it
      allDocs = docsCache;
      readyDocs = docsCache.filter(d => d.status === 'ready');
      console.log('[NAV] docs cache HIT (fresh)');
    } else if (docsCache) {
      // Cache is stale — use it immediately, refresh in background
      allDocs = docsCache;
      readyDocs = docsCache.filter(d => d.status === 'ready');
      console.log('[NAV] docs cache HIT (stale) — refreshing in background');
      apiFetch('/documents').then(d => {
        docsCache = d.documents || [];
        docsCacheTime = Date.now();
        console.log('[NAV] background refresh complete');
      }).catch(() => {});
    } else {
      // No cache — must fetch (first load, or user refreshed)
      console.log('[NAV] docs cache MISS — fetching');
      let docs = [];
      try { const data = await apiFetch('/documents'); docs = data.documents || []; }
      catch { docs = []; }
      if (myGeneration !== renderGeneration) return;
      docsCache = docs;
      docsCacheTime = Date.now();
      allDocs = docs;
      readyDocs = docs.filter(d => d.status === 'ready');
    }
  }

  // ── Render shell ─────────────────────────────────────────────
  const user = cachedUser;
  let pageContent;
  const pageTitles = { dashboard: 'Dashboard', chat: 'Ask AI', compare: 'Compare', review: 'Review', documents: 'Documents' };
  document.title = `DocuQuery \u2014 ${pageTitles[currentPage] || 'DocuQuery'}`;
  if (currentPage === 'chat') pageContent = renderChatPage();
  else if (currentPage === 'compare') pageContent = renderComparePage();
  else if (currentPage === 'review') pageContent = renderReviewPage();
  else if (currentPage === 'dashboard') pageContent = renderDashboardPage(user);
  else pageContent = renderDocumentsPage(user, allDocs);
  app.innerHTML = renderShell(user, pageContent);
  if (myGeneration !== renderGeneration) return;

  // ── Sidebar ──────────────────────────────────────────────────
  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');
  const menuBtn = document.getElementById('mobile-menu-btn');
  function openSidebar() { sidebar.classList.add('open'); overlay.classList.add('open'); }
  function closeSidebar() { sidebar.classList.remove('open'); overlay.classList.remove('open'); }
  menuBtn?.addEventListener('click', openSidebar);
  overlay?.addEventListener('click', closeSidebar);
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => { currentPage = btn.dataset.nav; closeSidebar(); renderDashboard(); });
  });
  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    activePolls.forEach(i => clearInterval(i)); activePolls.clear();
    cachedUser = null; // Clear cache on logout
    docsCache = null; docsCacheTime = 0;
    await supabase.auth.signOut();
    window.dispatchEvent(new Event('auth-change'));
  });
  document.getElementById('topbar-search')?.addEventListener('click', () => { currentPage = 'chat'; renderDashboard(); });

  reviewDocs = allDocs.filter(d => d.status === 'ready');
  if (currentPage === 'documents') initDocumentsPage(allDocs);
  if (currentPage === 'chat') initChatPage();
  if (currentPage === 'compare') initComparePage();
  if (currentPage === 'review') initReviewPage();
  if (currentPage === 'dashboard') initDashboardPage(user);
}
