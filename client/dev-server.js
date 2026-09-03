/**
 * esbuild dev server — replaces Vite for `npm run dev`.
 * esbuild has no native binary dependencies, so it works
 * when Windows Application Control blocks Rollup's .node file.
 *
 * - Bundles JS on startup + rebuilds on file change
 * - Serves index.html with the bundled script injected
 * - Proxies /api requests to the Express backend (port 3001)
 */
import { context } from 'esbuild';
import { createServer, request as httpRequest } from 'node:http';
import { readFileSync, watch } from 'node:fs';
import { resolve, relative } from 'node:path';
import { config } from 'dotenv';

config({ path: resolve('.env') });

const SRC   = resolve('src');
const OUT   = resolve('out');

// Build env injection script from .env values
const envVars = {
  VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL || '',
  VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY || '',
  VITE_API_URL: process.env.VITE_API_URL || '',  // empty = use relative /api (dev proxy)
};
const envScript = `<script>window.__ENV__=${JSON.stringify(envVars)}</script>`;
const PORT  = 5173;
const API   = 'http://localhost:3001';

// ── esbuild context ────────────────────────────────────────────────
const ctx = await context({
  entryPoints: [
    resolve('src/js/app.js'),
    ...['src/js/api.js', 'src/js/supabase.js',
        'src/js/pages/login.js', 'src/js/pages/signup.js',
        'src/js/pages/dashboard.js']
      .map(f => resolve(f)),
  ],
  outdir:       OUT,
  bundle:       true,
  format:       'esm',
  platform:     'browser',
  sourcemap:    true,
  logLevel:     'info',
});

await ctx.rebuild();

// ── file watcher ───────────────────────────────────────────────────
let rebuilding = false;
watch(SRC, { recursive: true }, async () => {
  if (rebuilding) return;
  rebuilding = true;
  try { await ctx.rebuild(); }
  catch (e) { console.error('Build error:', e.message); }
  finally { rebuilding = false; }
});

// ── HTTP server ────────────────────────────────────────────────────
createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // proxy /api → Express backend
  if (url.pathname.startsWith('/api')) {
    const target = new URL(url.pathname + url.search, API);
    const proxyReq = httpRequest(
      target,
      { method: req.method, headers: req.headers },
      proxyRes => {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res);
      }
    );
    req.pipe(proxyReq);
    proxyReq.on('error', () => { res.writeHead(502); res.end('Bad gateway'); });
    return;
  }

  // serve bundled JS from /out/
  if (url.pathname.startsWith('/out/')) {
    try {
      const file = readFileSync(resolve(OUT, url.pathname.slice(5)));
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end(file);
    } catch { res.writeHead(404); res.end('Not found'); }
    return;
  }

  // serve CSS from /src/
  if (url.pathname.startsWith('/src/')) {
    try {
      const file = readFileSync(resolve(url.pathname.slice(1)));
      const type = url.pathname.endsWith('.css') ? 'text/css' : 'text/plain';
      res.writeHead(200, { 'Content-Type': type });
      res.end(file);
    } catch { res.writeHead(404); res.end('Not found'); }
    return;
  }

  // serve public assets (favicon, logos, etc.)
  if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg') {
    try {
      const filePath = resolve('public', url.pathname.slice(1));
      const file = readFileSync(filePath);
      const ext = url.pathname.split('.').pop();
      const types = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      res.end(file);
    } catch { res.writeHead(404); res.end('Not found'); }
    return;
  }

  // serve index.html — inject bundled script
  if (url.pathname === '/' || url.pathname === '/index.html') {
    const html = readFileSync(resolve('index.html'), 'utf8');
    const patched = html
      .replace(/<script[^>]*src="[^"]*supabase[^"]*"><\/script>\s*\n?/, '')
      .replace('</head>', `  ${envScript}
</head>`)
      .replace('</body>', '  <script type="module" src="/out/app.js"></script>\n</body>');
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(patched);
    return;
  }

  res.writeHead(404); res.end('Not found');
}).listen(PORT, () => {
  console.log(`\n  🚀  DocuQuery dev server running at http://localhost:${PORT}\n`);
});
