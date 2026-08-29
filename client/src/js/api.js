import { supabase } from './supabase.js';

// In development, relative URLs work because esbuild dev-server proxies /api
// In production, use the configured backend URL
const env = (typeof window !== 'undefined' && window.__ENV__) || {};
const API_BASE = env.VITE_API_URL ? `${env.VITE_API_URL}/api` : '/api';

export async function apiFetch(path, options = {}) {
  // Get the current Supabase session token
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;

  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
    ...options,
  });

  const data = await res.json();

  console.log(`[API] ${options.method || 'GET'} ${path} → ${res.status}`, data);

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data;
}
