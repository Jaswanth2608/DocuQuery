import { createClient } from '@supabase/supabase-js';

const env = (typeof window !== 'undefined' && window.__ENV__) || {};

const SUPABASE_URL = env.VITE_SUPABASE_URL || 'https://YOUR_PROJECT.supabase.co';
const SUPABASE_ANON_KEY = env.VITE_SUPABASE_ANON_KEY || 'YOUR_ANON_KEY';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
