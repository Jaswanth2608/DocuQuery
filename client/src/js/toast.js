/**
 * DocuQuery — Toast Notification System
 *
 * Lightweight, accessible toast notifications.
 * Usage: showToast('Document uploaded', 'success');
 */

let toastContainer = null;

function ensureContainer() {
  if (toastContainer) return toastContainer;
  toastContainer = document.createElement('div');
  toastContainer.className = 'toast-container';
  toastContainer.setAttribute('role', 'status');
  toastContainer.setAttribute('aria-live', 'polite');
  toastContainer.setAttribute('aria-label', 'Notifications');
  document.body.appendChild(toastContainer);
  return toastContainer;
}

/**
 * Show a toast notification.
 * @param {string} message - The message to display
 * @param {'success'|'error'|'warning'|'info'} type - Toast type
 * @param {number} duration - Auto-dismiss in ms (default 4000)
 */
export function showToast(message, type = 'info', duration = 4000) {
  const container = ensureContainer();

  const icons = { success: '✓', error: '✕', warning: '⚠', info: 'ℹ' };
  const icon = icons[type] || icons.info;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span class="toast-icon">${icon}</span>
    <span class="toast-message">${escapeToast(message)}</span>
    <button class="toast-close" aria-label="Dismiss notification">✕</button>
  `;

  // Close on click
  const close = () => {
    toast.classList.add('toast-exit');
    setTimeout(() => toast.remove(), 200);
  };

  toast.querySelector('.toast-close').addEventListener('click', close);

  // Auto-dismiss
  const timer = setTimeout(close, duration);

  // Pause on hover
  toast.addEventListener('mouseenter', () => clearTimeout(timer));
  toast.addEventListener('mouseleave', () => {
    setTimeout(close, 2000);
  });

  container.appendChild(toast);

  // Trigger entrance animation
  requestAnimationFrame(() => toast.classList.add('toast-enter'));

  return { close };
}

function escapeToast(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Show a confirmation dialog.
 * @param {object} options
 * @param {string} options.title - Dialog title
 * @param {string} options.message - Dialog message
 * @param {string} options.confirmLabel - Confirm button text (default: "Confirm")
 * @param {string} options.cancelLabel - Cancel button text (default: "Cancel")
 * @param {'danger'|'primary'} options.variant - Button variant
 * @returns {Promise<boolean>} - true if confirmed, false if cancelled
 */
export function showConfirm({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', variant = 'primary' }) {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'dialog-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'dialog-title');

    const btnClass = variant === 'danger' ? 'btn btn-danger' : 'btn btn-primary';

    overlay.innerHTML = `
      <div class="dialog-card">
        <div class="dialog-header">
          <h3 id="dialog-title">${escapeToast(title)}</h3>
        </div>
        <div class="dialog-body">
          <p>${escapeToast(message)}</p>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-secondary dialog-cancel" aria-label="Cancel">${escapeToast(cancelLabel)}</button>
          <button class="${btnClass} dialog-confirm" aria-label="${escapeToast(confirmLabel)}">${escapeToast(confirmLabel)}</button>
        </div>
      </div>
    `;

    function close(result) {
      overlay.classList.add('dialog-exit');
      setTimeout(() => overlay.remove(), 150);
      resolve(result);
    }

    overlay.querySelector('.dialog-cancel').addEventListener('click', () => close(false));
    overlay.querySelector('.dialog-confirm').addEventListener('click', () => close(true));

    // Click outside to close
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });

    // Escape to close
    const onKey = (e) => {
      if (e.key === 'Escape') { close(false); document.removeEventListener('keydown', onKey); }
    };
    document.addEventListener('keydown', onKey);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('dialog-enter');
      overlay.querySelector('.dialog-confirm').focus();
    });
  });
}
