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

## Authentication Setup

### Email/Password

Enable in Supabase Dashboard → Authentication → Providers → Email.

### Google OAuth

**Step 1 — Google Cloud Console:**

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a project (or use existing)
3. Go to **APIs & Services → OAuth consent screen**
4. Choose **External** → Create
5. Fill in app name, email, scopes (`email`, `profile`)
6. Save → go to **Credentials**
7. Click **Create Credentials → OAuth Client ID**
8. Application type: **Web application**
9. Add Authorized redirect URI (get this from Step 2)
10. Copy the **Client ID** and **Client Secret**

**Step 2 — Supabase Dashboard:**

1. Go to **Authentication → Providers → Google**
2. Enable Google provider
3. Paste your **Client ID** and **Client Secret**
4. Copy the **Redirect URL** shown — paste it into Google Cloud Console as the Authorized redirect URI
5. Save

**Step 3 — Frontend:**

The Google Sign-In button uses `window.location.origin` as the redirect target, so it works automatically for both localhost and production.

## Supabase Storage Setup

### Step 1 — Create Bucket

Go to **Supabase Dashboard → Storage → New Bucket**:

- **Name:** `documents`
- **Public:** No (private)
- **File size limit:** 50 MB
- **Allowed MIME types:**
  - `application/pdf`
  - `application/vnd.openxmlformats-officedocument.wordprocessingml.document`

### Step 2 — Run Storage Policies

Go to **SQL Editor** → paste contents of `docs/storage-policies.sql` → **Run**.

This ensures users can only access their own files in storage.

### Supported Files

| Format | Extension | Max Size |
|--------|-----------|----------|
| PDF | `.pdf` | 20 MB |
| Word Document | `.docx` | 20 MB |

## Project Structure

```
client/          Vite frontend
server/          Express API
docs/            Architecture + schema docs
```
