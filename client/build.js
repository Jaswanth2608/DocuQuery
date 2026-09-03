/**
 * Production build script — uses esbuild (no native binary issues on Windows).
 * Output goes to client/dist/ for Vercel deployment.
 *
 * Usage: node build.js
 *
 * Environment variables (set in Vercel):
 *   VITE_SUPABASE_URL    — Supabase project URL
 *   VITE_SUPABASE_ANON_KEY — Supabase anon key
 *   VITE_API_URL         — Backend API URL (e.g., https://your-app.onrender.com)
 */
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, 'dist');

// Clean previous build
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// Read env vars for injection
const envVars = {
  VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL || '',
  VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY || '',
  VITE_API_URL: process.env.VITE_API_URL || '',
};
const envScript = `<script>window.__ENV__=${JSON.stringify(envVars)}</script>`;

// Bundle JS
await build({
  entryPoints: [resolve(__dirname, 'src/js/app.js')],
  outdir: resolve(OUT, 'out'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  sourcemap: false,
  logLevel: 'info',
});

// Process index.html — inject env + bundled script
let html = readFileSync(resolve(__dirname, 'index.html'), 'utf8');
html = html
  .replace(/<script[^>]*src="[^"]*supabase[^"]*"><\/script>\s*\n?/, '')
  .replace('</head>', `  ${envScript}\n</head>`)
  .replace('</body>', '  <script type="module" src="/out/app.js"></script>\n</body>');
writeFileSync(resolve(OUT, 'index.html'), html);

// Copy CSS
mkdirSync(resolve(OUT, 'src/css'), { recursive: true });
cpSync(resolve(__dirname, 'src/css/main.css'), resolve(OUT, 'src/css/main.css'));

// Copy public assets (favicon, logo, etc.)
const publicDir = resolve(__dirname, 'public');
try {
  cpSync(publicDir, OUT, { recursive: true });
} catch { /* no public dir */ }

console.log(`\n  ✅  Build complete → ${OUT}`);
console.log(`  📦  Upload the contents of dist/ to Vercel\n`);
