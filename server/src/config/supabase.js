import { createClient } from '@supabase/supabase-js';

const supabase = process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
  : null;

if (!supabase) {
  console.warn('⚠️  Supabase not configured — auth endpoints will not work. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env');
}

export default supabase;
