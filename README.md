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

## Project Structure

```
client/          Vite frontend
server/          Express API
docs/            Architecture docs
```
