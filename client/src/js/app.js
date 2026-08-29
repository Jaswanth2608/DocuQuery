import { apiFetch } from './api.js';

const app = document.getElementById('app');

async function init() {
  try {
    const health = await apiFetch('/health');
    app.innerHTML = renderWelcome(health);
  } catch {
    app.innerHTML = renderWelcome(null);
  }
}

function renderWelcome(health) {
  const status = health
    ? `<span style="color: var(--success);">● Connected</span>`
    : `<span style="color: var(--danger);">● Disconnected</span>`;

  return `
    <div style="
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      text-align: center;
      padding: 2rem;
    ">
      <h1 style="
        font-size: 3rem;
        font-weight: 700;
        background: linear-gradient(135deg, var(--primary), #a78bfa);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin-bottom: 0.5rem;
      ">
        DocuQuery
      </h1>
      <p style="color: var(--text-muted); font-size: 1.1rem; margin-bottom: 2rem;">
        AI Document Intelligence Platform
      </p>
      <div style="
        background: var(--bg-card);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        padding: 1.5rem 2rem;
        font-size: 0.95rem;
      ">
        <div style="margin-bottom: 0.75rem;">
          API: ${status}
        </div>
        <div style="color: var(--text-muted); font-size: 0.85rem;">
          Phase 1 — Project Setup Complete
        </div>
      </div>
    </div>
  `;
}

init();
