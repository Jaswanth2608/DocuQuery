# DocuQuery — Phase 0: System Architecture

> **Goal of this phase:** Understand *what* we're building and *why*, before writing a single line of code.

---

## 1. What is DocuQuery?

DocuQuery is an **AI document intelligence platform**. In plain terms:

> You upload documents (PDFs, Word files). The system reads them, breaks them into pieces, converts them into numbers (embeddings) that capture *meaning*, stores them in a database, and when you ask a question in plain English, it finds the most relevant pieces, sends them to an AI model, and gives you an answer with citations pointing to the exact document and page.

**This is a RAG application.** Not a chatbot. Not a search engine. Not an agent. We'll clarify those distinctions below.

---

## 2. The Full Data Flow

Here is every step from "user uploads a PDF" to "user gets an answer":

```
┌─────────────────────────────────────────────────────────────────────┐
│                        DOCUQUERY SYSTEM                             │
│                                                                     │
│  ┌──────────┐    ┌──────────┐    ┌──────────────────────────────┐  │
│  │          │    │          │    │       BACKEND (Express)       │  │
│  │  USER    │◄──►│ FRONTEND │◄──►│                              │  │
│  │(Browser) │    │ (HTML/   │    │  ┌────────┐  ┌────────────┐  │  │
│  │          │    │  CSS/JS) │    │  │  Auth  │  │ Document   │  │  │
│  └──────────┘    └──────────┘    │  │  JWT   │  │ Upload     │  │  │
│                                  │  └────────┘  └─────┬──────┘  │  │
│                                  │                    │         │  │
│                                  │              ┌─────▼──────┐  │  │
│                                  │              │  Text      │  │  │
│                                  │              │ Extraction │  │  │
│                                  │              └─────┬──────┘  │  │
│                                  │                    │         │  │
│                                  │              ┌─────▼──────┐  │  │
│                                  │              │  Chunking  │  │  │
│                                  │              └─────┬──────┘  │  │
│                                  │                    │         │  │
│                                  │              ┌─────▼──────┐  │  │
│                                  │              │ Embeddings │  │  │
│                                  │              └─────┬──────┘  │  │
│                                  │                    │         │  │
│                                  └────────────────────┼─────────┘  │
│                                                       │            │
│  ┌────────────────────────────────────────────────────▼──────────┐ │
│  │                   PostgreSQL + pgvector                       │ │
│  │                                                               │ │
│  │  users │ documents │ document_chunks │ conversations │ msgs  │ │
│  │                                                               │ │
│  └───────────────────────────────────────────────────────────────┘ │
│                                                                     │
│  ┌───────────────────────────────────────────────────────────────┐ │
│  │                    RAG Pipeline                               │ │
│  │                                                               │ │
│  │  User Question ──► Question Embedding ──► Vector Search       │ │
│  │       │                                        │              │ │
│  │       │              ┌─────────────────────────▼──────────┐   │ │
│  │       │              │  Top-K Relevant Chunks Retrieved    │   │ │
│  │       │              └─────────────────────────┬──────────┘   │ │
│  │       │                                        │              │ │
│  │       │              ┌─────────────────────────▼──────────┐   │ │
│  │       └─────────────►│  Context = chunks + user question  │   │ │
│  │                      │  Sent to LLM                       │   │ │
│  │                      └─────────────────────────┬──────────┘   │ │
│  │                                                │              │ │
│  │                      ┌─────────────────────────▼──────────┐   │ │
│  │                      │  LLM Answer + Citations            │   │ │
│  │                      └────────────────────────────────────┘   │ │
│  └───────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. Component Breakdown

### 3.1 Frontend (HTML / CSS / JavaScript)

**What it does:** The user interface. A single-page application that communicates with the backend via REST API calls.

**Why vanilla JS, not React?**
React is a great tool, but for a project you want to *understand deeply*, vanilla JS forces you to learn what React abstracts away: DOM manipulation, event handling, state management, rendering. If your goal is to impress in interviews by demonstrating understanding — not just framework familiarity — this is the better path. You can always add React later.

**Key screens:**
- Login / Register
- Dashboard (overview of documents, recent activity)
- Document Manager (upload, list, view, delete)
- AI Workspace (ask questions, get answers with citations)
- Document Analysis (extraction, comparison, review)

---

### 3.2 Backend (Node.js + Express.js)

**What it does:** Everything that isn't the UI. It's the brain of the operation.

**Why Express?** It's the most widely-used Node.js web framework. It's simple, has a massive ecosystem, and is easy to deploy. It handles routing, middleware, file uploads, and API responses.

**Key responsibilities:**
- Authentication (register, login, session management)
- File upload handling (multipart/form-data)
- Document processing pipeline (text extraction → chunking → embedding)
- RAG query pipeline (question → search → LLM → answer)
- REST API for all frontend operations

**How Express works (simplified):**

```
Request → Middleware → Route Handler → Response

Example:
POST /api/documents/upload
  → authMiddleware (verify JWT)
  → uploadHandler (receive file)
  → processDocument (extract, chunk, embed)
  → storeInDatabase
  → respond with document metadata
```

**Middleware** is just a function that runs *before* your route handler. It can:
- Check authentication
- Validate input
- Log requests
- Handle errors
- Compress responses

Think of middleware as a chain of checkpoints that every request passes through.

---

### 3.3 PostgreSQL Database

**What it does:** Stores all persistent data — users, documents, chunks, conversations, messages.

**Why PostgreSQL?**
- It's the most popular open-source relational database.
- It has `pgvector`, an extension that lets us store and search vectors *directly in the database*.
- It supports JSON for flexible structured data.
- It's free, battle-tested, and easy to deploy.

**Why not MongoDB?**
Relational data (users → documents → chunks → conversations) maps naturally to relational tables with foreign keys. Vector search is a first-class citizen with pgvector. MongoDB is great for other projects, but PostgreSQL is the right tool here.

**What is pgvector?**
`pgvector` is a PostgreSQL extension that adds a `vector` data type. You can store a vector (a list of numbers, like `[0.12, -0.45, 0.78, ...]`) and search for the *nearest* vectors using distance metrics. This is what makes semantic search possible directly in the database — no separate vector database needed.

---

### 3.4 Document Processing Pipeline

This is a sequence of steps that happens when a user uploads a document:

```
Upload PDF/DOCX
    │
    ▼
┌──────────────┐
│ Text         │  Extract all text from the document
│ Extraction   │  (pdf-parse for PDF, mammoth for DOCX)
└──────┬───────┘
       │
       ▼
┌──────────────┐
│ Chunking     │  Split the text into smaller pieces
│              │  (500-1000 characters each, with overlap)
└──────┬───────┘
       │
       ▼
┌──────────────┐
│ Embedding    │  Convert each chunk into a vector
│ Generation   │  (using an embedding API like OpenAI's)
└──────┬───────┘
       │
       ▼
┌──────────────┐
│ Storage      │  Store chunks + vectors in PostgreSQL
│              │  (using pgvector)
└──────────────┘
```

**Why can't we just send the entire document to an LLM?**
Because LLMs have **context limits**. Even the best models (GPT-4, Claude) can only handle a fixed number of tokens (roughly 128K-200K tokens, which is about 96K-150K words). A large legal document can easily exceed this. More importantly, even if it fits, the LLM's attention is spread thin — it may miss relevant details. Chunking + retrieval gives the LLM focused, relevant context.

**What is a chunk?**
A chunk is a meaningful fragment of a document — typically a paragraph or section. Each chunk carries metadata: which document it came from, which page, and its position. This metadata is what enables citations later.

---

### 3.5 Embeddings

**What is an embedding?**
An embedding is a **vector representation of text** — a list of numbers (typically 1,536 or 3,072 numbers) that captures the *meaning* of the text.

```
"The employee is entitled to 20 days of annual leave"
  → [0.023, -0.142, 0.087, 0.334, ..., 0.156]  (1,536 numbers)
```

Two things with similar meanings will have vectors that are *close together* in vector space. Two things with different meanings will be *far apart*.

**Why does this matter?**
When a user asks "How many vacation days am I allowed?", we can:
1. Convert the question into an embedding.
2. Search for document chunks whose embeddings are *closest* to the question's embedding.
3. Those chunks are semantically relevant — even if they don't contain the exact words "vacation days." The phrase "annual leave" is *semantically similar*.

This is **semantic search** — search by meaning, not just keywords.

---

### 3.6 RAG (Retrieval-Augmented Generation)

**This is the core concept of the project.**

**What is RAG?**
RAG = Retrieval-Augmented Generation. It means:
1. **Retrieve** relevant information from your documents first.
2. **Augment** the user's question with that retrieved context.
3. **Generate** an answer using an LLM, grounded in that context.

**Why RAG instead of just asking the LLM?**
- The LLM doesn't know about your documents. It only knows what it was trained on.
- RAG gives the LLM access to *your specific data* without fine-tuning.
- RAG reduces hallucination because the LLM is forced to answer based on retrieved evidence.
- RAG provides citations because we know exactly which chunks were used.

**The RAG flow in DocuQuery:**

```
User asks: "What is the refund policy?"
    │
    ▼
Convert question to embedding
    │
    ▼
Search pgvector for top-5 most relevant chunks
    │
    ▼
Build a prompt:
  "Based on the following document excerpts, answer the user's question.
   
   Context:
   [Chunk 1 from RefundPolicy.pdf, page 3]
   [Chunk 2 from TermsOfService.pdf, page 7]
   
   Question: What is the refund policy?
   
   Cite your sources."
    │
    ▼
Send prompt to LLM (e.g., GPT-4)
    │
    ▼
LLM returns answer with citations
    │
    ▼
Display answer + source references to user
```

---

### 3.7 LLM (Large Language Model)

**What is an LLM?**
A large language model is a neural network trained on vast amounts of text. It can:
- Understand and generate natural language.
- Follow instructions (answer questions, summarize, extract information).
- Reason over context you provide.

**What LLM will we use?**
OpenAI's GPT-4o (or GPT-4o-mini for cost efficiency). It offers:
- A chat completion API (for Q&A).
- Structured output support (for extraction).
- Good instruction-following.
- Wide availability and documentation.

**When do we use the LLM vs. normal code?**

| Task | Use | Why |
|------|-----|-----|
| Extract text from PDF | Normal code (`pdf-parse`) | Deterministic, no reasoning needed |
| Chunk text | Normal code (string splitting) | Rule-based, no intelligence needed |
| Answer a question from documents | LLM | Requires understanding and reasoning |
| Compare two documents | LLM | Requires synthesis and judgment |
| Validate an email address | Normal code (regex) | Deterministic, no intelligence needed |
| Extract structured data from text | LLM | Requires understanding context |

**Rule of thumb:** Use an LLM when the task requires *understanding*, *reasoning*, or *synthesis*. Use normal code when the task is *deterministic* or *rule-based*.

---

## 4. The Three Types of AI Applications

This is a critical distinction for interviews:

### LLM Application
- **What:** An app that uses an LLM to process or generate text.
- **Example:** A chatbot that answers general knowledge questions.
- **No document retrieval.** The LLM relies only on its training data.
- **Risk:** High hallucination. The model may invent facts.

### RAG Application
- **What:** An app that retrieves relevant information first, then uses an LLM to generate an answer grounded in that information.
- **Example:** DocuQuery — answers questions based on your uploaded documents.
- **Reduced hallucination** because the LLM is constrained to retrieved context.
- **Citations** are possible because we know which chunks were used.

### Agentic AI Application
- **What:** An app where the LLM autonomously takes actions — calls tools, makes decisions, loops through steps, and adapts its approach based on results.
- **Example:** An AI that reads your email, decides to draft a reply, checks your calendar, and sends a meeting invite — all autonomously.
- **More complex.** Requires tool-use frameworks, error recovery, and careful prompt engineering.

**DocuQuery is a RAG application.** We may use LLM structured output for extraction and comparison, but the core loop is: retrieve → generate. There is no autonomous agent behavior.

---

## 5. Database Schema Overview

Here's a bird's-eye view of how the data is organized. (We'll design the full schema in Phase 2.)

```
┌─────────────┐
│    users     │  id, email, password_hash, name, created_at
└──────┬──────┘
       │ 1:N
       ▼
┌──────────────────┐
│   documents      │  id, user_id, filename, file_path, file_type,
│                  │  file_size, extracted_text, status, metadata,
│                  │  created_at, updated_at
└──────┬───────────┘
       │ 1:N
       ▼
┌──────────────────┐
│ document_chunks  │  id, document_id, content, chunk_index,
│                  │  page_number, metadata, embedding (vector),
│                  │  created_at
└──────────────────┘

┌──────────────────┐
│  conversations   │  id, user_id, title, created_at, updated_at
└──────┬───────────┘
       │ 1:N
       ▼
┌──────────────────┐
│    messages      │  id, conversation_id, role (user/assistant),
│                  │  content, sources (JSON), created_at
└──────────────────┘

┌──────────────────┐
│    analyses      │  id, user_id, document_ids (JSON), type,
│                  │  result (JSON), created_at
└──────────────────┘
```

**Key relationships:**
- A **user** has many **documents** (1:N).
- A **document** has many **chunks** (1:N).
- A **user** has many **conversations** (1:N).
- A **conversation** has many **messages** (1:N).
- An **analysis** can reference multiple documents (for comparison/review).

---

## 6. API Structure Overview

```
Authentication:
  POST   /api/auth/register     — Create account
  POST   /api/auth/login        — Get JWT token
  GET    /api/auth/me           — Get current user

Documents:
  POST   /api/documents/upload   — Upload document
  GET    /api/documents          — List user's documents
  GET    /api/documents/:id      — Get document details
  DELETE /api/documents/:id      — Delete document

AI Workspace:
  POST   /api/chat               — Ask a question (RAG)
  GET    /api/conversations      — List conversations
  GET    /api/conversations/:id  — Get conversation history
  DELETE /api/conversations/:id  — Delete conversation

Analysis:
  POST   /api/analysis/extract   — Extract structured info
  POST   /api/analysis/compare   — Compare documents
  POST   /api/analysis/review    — Review against criteria
  GET    /api/analysis           — List past analyses
```

All routes except `/api/auth/register` and `/api/auth/login` require a valid JWT token in the `Authorization` header.

---

## 7. Deployment Architecture

```
┌────────────────────┐
│      Vercel         │  ← Serves static HTML/CSS/JS
│   (Frontend)        │     Makes API calls to backend URL
└────────┬───────────┘
         │ HTTPS
         ▼
┌────────────────────┐
│      Render         │  ← Runs Express.js server
│   (Backend)         │     Handles all API routes
└────────┬───────────┘
         │ Connection string
         ▼
┌────────────────────┐
│   PostgreSQL        │  ← Stores all data + vectors
│  (Supabase /        │     pgvector extension enabled
│   Neon / Render)    │
└────────────────────┘
```

**Environment variables:**
- `DATABASE_URL` — PostgreSQL connection string
- `JWT_SECRET` — Secret key for signing tokens
- `OPENAI_API_KEY` — API key for embeddings + LLM
- `PORT` — Server port (Render sets this automatically)
- `CORS_ORIGIN` — Frontend URL for CORS

**No secrets in the frontend.** The frontend never sees API keys. It only communicates with the backend via authenticated REST calls.

---

## 8. Technology Summary

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Frontend | HTML, CSS, JavaScript | User interface |
| Backend | Node.js, Express.js | API server, business logic |
| Database | PostgreSQL + pgvector | Data storage + vector search |
| Auth | JWT + bcrypt | Secure authentication |
| LLM | OpenAI GPT-4o / GPT-4o-mini | Question answering, extraction |
| Embeddings | OpenAI text-embedding-3-small | Text → vector conversion |
| PDF parsing | pdf-pdf-parse | Extract text from PDFs |
| DOCX parsing | mammoth | Extract text from DOCX |
| Deployment | Vercel + Render | Frontend + Backend hosting |

---

## 9. Cost Considerations

This project can run cheaply:

- **OpenAI embeddings:** ~$0.00002 per 1K tokens. A 50-page document might cost $0.01-0.05 to embed.
- **GPT-4o-mini for RAG answers:** Very affordable. Each query with context might cost $0.001-0.01.
- **PostgreSQL:** Free tier on Supabase or Neon.
- **Render:** Free tier for backend (spins down after inactivity).
- **Vercel:** Free tier for static frontend.

Total cost for moderate usage: **under $5/month**.

---

## 10. What We're NOT Building

It's equally important to know what's out of scope:

- ❌ Real-time document collaboration
- ❌ Autonomous AI agents with tool use
- ❌ Fine-tuning custom models
- ❌ Video/audio processing
- ❌ Multi-tenant SaaS with billing
- ❌ Microservices architecture
- ❌ Kubernetes or containerization
- ❌ WebSocket real-time streaming (we may add basic streaming, but it's not the focus)

We're building a focused, well-architected RAG application — not trying to build the next ChatGPT.

---

## Summary

**DocuQuery** is a RAG application with:
- A clean frontend (HTML/CSS/JS)
- A well-structured Express backend
- PostgreSQL with pgvector for data + vector storage
- A document processing pipeline (extract → chunk → embed)
- A RAG query pipeline (retrieve → augment → generate)
- JWT authentication for security
- Structured extraction, comparison, and review features

Every component has a clear purpose. No unnecessary complexity.

**Next step: Phase 1 — Project Setup.** We'll create the actual project structure, initialize npm, set up Express, configure environment variables, and get a "Hello World" server running.

---

*Ready for Phase 1 when you are.*
