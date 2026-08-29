# DocuQuery

AI Document Intelligence Platform — ask questions about your documents and get answers with citations.

## Tech Stack

- **Frontend:** HTML, CSS, JavaScript (Vite)
- **Backend:** Node.js, Express
- **Database:** PostgreSQL + pgvector (Supabase)
- **AI:** OpenAI embeddings + GPT-4o

## Getting Started

### Frontend

```bash
cd client
npm install
npm run dev
```

### Backend

```bash
cd server
cp .env.example .env   # fill in your values
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`, backend on `http://localhost:3001`.

## Database Setup (Supabase)

1. Create a free project at [supabase.com](https://supabase.com)
2. Go to **SQL Editor** in the dashboard
3. Paste the contents of `docs/database-schema.sql`
4. Click **Run**

This creates all tables, RLS policies, indexes, and triggers.

## Project Structure

```
client/          Vite frontend
server/          Express API
docs/            Architecture + schema docs
```
