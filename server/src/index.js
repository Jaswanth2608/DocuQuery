import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import documentRoutes from './routes/documents.js';
import chatRoutes from './routes/chat.js';
import dashboardRoutes from './routes/dashboard.js';

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3001;

// ── Security Headers ───────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // CSP is handled by frontend/Vercel
  crossOriginEmbedderPolicy: false, // Allow Supabase/Groq resources
}));

// ── CORS ────────────────────────────────────────────────────────────
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // mobile apps, curl
    if (allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));

// ── Body Parser ─────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));

// ── Rate Limiting ───────────────────────────────────────────────────
// Global: 200 requests per 15 minutes per IP
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
});
app.use(globalLimiter);

// Expensive endpoints: 20 requests per 15 minutes per IP
const expensiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded for this operation. Please wait before trying again.' },
});

// ── Public Routes ───────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'DocuQuery API is running' });
});

// ── Auth Routes ─────────────────────────────────────────────────────
app.use('/api/auth', authRoutes);

// ── Document Routes ─────────────────────────────────────────────────
app.use('/api/documents', documentRoutes);

// ── Chat / RAG Routes (expensive — LLM + embeddings) ──────────────
app.use('/api/chat', expensiveLimiter, chatRoutes);

// ── Dashboard Route ─────────────────────────────────────────────────
app.use('/api/dashboard', dashboardRoutes);

// ── Error Handler ───────────────────────────────────────────────────
app.use((err, req, res, next) => {
  if (err.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed by CORS policy' });
  }
  console.error('[Server Error]', err.stack || err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start Server ────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`DocuQuery API running on http://localhost:${PORT}`);
});
