import { supabase } from './supabase.js';

// In development, relative URLs work because esbuild dev-server proxies /api
// In production, use the configured backend URL
const env = (typeof window !== 'undefined' && window.__ENV__) || {};
export const API_BASE = env.VITE_API_URL ? `${env.VITE_API_URL}/api` : '/api';

/**
 * Map HTTP status codes to clean user-facing messages.
 */
function httpErrorMessage(status) {
  const messages = {
    400: 'Invalid request. Please check your input.',
    401: 'Your session has expired. Please sign in again.',
    403: 'You don\'t have permission to do that.',
    404: 'The requested resource was not found.',
    413: 'File is too large. Maximum size is 20MB.',
    429: 'Too many requests. Please wait a moment and try again.',
    500: 'Something went wrong on our end. Please try again.',
    502: 'Server is temporarily unavailable. Please try again.',
    503: 'Service is temporarily unavailable. Please try again.',
    504: 'Request timed out. Please try again.',
  };
  return messages[status] || `Request failed (${status}). Please try again.`;
}

/**
 * Parse response safely — handles JSON, plain text, HTML errors, and proxy errors.
 */
async function parseResponse(res) {
  const ct = res.headers.get('content-type') || '';

  // Try JSON first
  if (ct.includes('application/json')) {
    try {
      return await res.json();
    } catch {
      return { error: 'Invalid response from server.' };
    }
  }

  // For HTML/text responses (e.g., 502 Bad Gateway from proxy)
  const text = await res.text().catch(() => '');

  // If it looks like HTML, it's likely a gateway/proxy error
  if (text.includes('<html') || text.includes('<!DOCTYPE')) {
    return { error: httpErrorMessage(res.status) };
  }

  // Try parsing as JSON (some servers send JSON with wrong content-type)
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return { error: httpErrorMessage(res.status) };
    }
  }

  return { error: httpErrorMessage(res.status) };
}

/**
 * Make an authenticated API request with robust error handling.
 */
export async function apiFetch(path, options = {}) {
  // Get the current Supabase session token
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  // Check for expired session before making the request
  if (session && session.expires_at && session.expires_at * 1000 < Date.now()) {
    // Try refreshing the session
    try {
      const { data: { session: refreshed } } = await supabase.auth.refreshSession();
      if (refreshed?.access_token) {
        return apiFetch(path, options); // retry with refreshed token
      }
    } catch {
      // Refresh failed — session is truly expired
    }
    throw new Error('Your session has expired. Please sign in again.');
  }

  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
      ...options,
    });
  } catch (fetchErr) {
    // Network failure, DNS error, CORS block, etc.
    if (fetchErr.name === 'TypeError' && fetchErr.message.includes('Failed to fetch')) {
      throw new Error('Unable to connect to DocuQuery. Check your connection and try again.');
    }
    if (fetchErr.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw new Error('Network error. Check your connection and try again.');
  }

  const data = await parseResponse(res);

  console.log(`[API] ${options.method || 'GET'} ${path} → ${res.status}`);

  if (!res.ok) {
    // Use server error message if available, otherwise use our mapped message
    throw new Error(data.error || httpErrorMessage(res.status));
  }

  return data;
}
