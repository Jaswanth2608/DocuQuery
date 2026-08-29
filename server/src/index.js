import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth.js';
import documentRoutes from './routes/documents.js';
import chatRoutes from './routes/chat.js';

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3001;

app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());

// Public routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'DocuQuery API is running' });
});

// Auth routes
app.use('/api/auth', authRoutes);

// Document routes
app.use('/api/documents', documentRoutes);

// Chat / RAG routes
app.use('/api/chat', chatRoutes);

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`DocuQuery API running on http://localhost:${PORT}`);
});
