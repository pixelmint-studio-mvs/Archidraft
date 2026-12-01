# PIXMINT BOT 3.0 — MASTER ARCHITECTURE SPECIFICATION
## Authoritative Architecture, System Boundaries & Dual-Repository Integration Contract

**System:** PIXMINT BOT 3.0 Architectural AI Engine  
**Host Platform:** ARCHI DRAFT (Draughtsman Studio)  
**Engineering Team:** PixelMint Studio MVS  
**Status:** Canonical Production Reference  
**Last Updated:** November 9, 2026  

---

## 1. System Overview & Executive Summary

PIXMINT BOT 3.0 is a specialized, context-aware artificial intelligence assistant engineered specifically for architectural drafting, CAD standards, engineering document lifecycles, and student training governance within the **ARCHI DRAFT** ecosystem.

Unlike generic conversational bots, PIXMINT BOT enforces:
1. **Server-Authoritative Role Governance:** Zero trust in client-supplied role flags; every request resolves permissions against Cloudflare D1 via cryptographic Firebase tokens.
2. **Deterministic Grounded Answer Generation:** Responses are constructed from verified knowledge chunks with strict demarcation between educational drafting standards and certified structural engineering advice.
3. **Controlled Multi-Stage Reasoning Pipeline:** Normalization → Entity Extraction → Intent Detection → Context Resolution → Role-Filtered Retrieval → Answer Synthesis → Citation Validation.
4. **Zero-Hallucination & Honest Fallback:** Out-of-scope or unverified capabilities trigger explicit uncertainty notices rather than fabricated features.

```mermaid
flowchart TD
    User([User in Flutter / Web]) -->|Query + Firebase Token| CFWorker[Cloudflare Worker Hono API]
    CFWorker -->|1. Token Verify| FBAuth[Firebase Auth JWKS]
    CFWorker -->|2. Authoritative Role| D1Users[(Cloudflare D1 Users)]
    CFWorker -->|3. Reasoning Pipeline| Pipeline[PIXMINT Controlled Pipeline]
    Pipeline -->|Spelling & Normalization| Norm[Query Normalizer]
    Pipeline -->|CAD & Architecture Entities| Extractor[Entity Extractor]
    Pipeline -->|Intent Classification| IntentDet[Intent Detector]
    Pipeline -->|Multi-Turn Pronoun Resolution| ContextRes[Context Resolver]
    ContextRes -->|Role-Filtered Search| Retriever[Knowledge Retriever]
    Retriever --> EmbeddedChunks[(Embedded Knowledge Base)]
    Retriever --> ArchChunks[(Architectural Knowledge Pack)]
    Retriever --> D1KB[(D1 Dynamic Knowledge Sources)]
    Pipeline -->|Grounded Synthesis| Synth[Adaptive Answer Generator]
    Synth -->|Jurisdiction Disclaimer| Disclaimer[Engineering Notice Gate]
    Synth -->|Source Traceability| Validator[Citation Validator]
    Validator --> Response([Structured JSON Response])
```

---

## 2. Dual-Repository Context & Responsibilities

The system spans two repositories with an explicit, synchronized boundary:

### Repository A: Standalone PIXMINT BOT
- **Path / Remote:** `c:\Users\Mohammed Anas N\Desktop\PIXMINT BOT` / `https://github.com/pixelmint-studio-mvs/PIXMINT-BOT`
- **Primary Responsibilities:**
  - Independent, reusable Flutter chat package module (`pixmint_bot.dart`).
  - Living robot mascot identity, custom Canvas painter (`PixmintMascotPainter`), and 7 animation states (`idle`, `greeting`, `listening`, `thinking`, `answering`, `success`, `error`).
  - Standalone knowledge engine client fallback (`PixmintKnowledgeEngine`).
  - Upstream prototype Worker implementation and schema migration blueprints (`0017_pixmint_bot.sql`, `0018_knowledge_approval.sql`).

### Repository B: ARCHI DRAFT Monorepo
- **Path / Remote:** `c:\Users\Mohammed Anas N\Desktop\Archidraft` / `https://github.com/pixelmint-studio-mvs/Archidraft`
- **Target Branch:** `COMPLETED-INTERGRATION`
- **Primary Responsibilities:**
  - Production ARCHI DRAFT Flutter application integrating the bot across Engineer, Draughtsman, Student, and Client portals (`lib/src/features/pixmint_bot/`).
  - Next.js Admin Web Bot Control Center (`apps/admin-web/src/app/bot`).
  - Unified production Cloudflare Worker / Hono backend (`worker/src/pixmint/` and `worker/src/index.ts`).
  - Authoritative Cloudflare D1 database and R2 cloud storage bindings.
  - Multi-portal session persistence, audit logging, telemetry, and rate limiting.

### Repository Boundary & Contract Table

| Functional Component | Repository A (Standalone) | Repository B (ARCHI DRAFT) | Sync Contract Invariant |
|---|---|---|---|
| **Mascot Presentation** | Canonical Painter (`PixmintMascotPainter`) | Mirrored in `lib/src/features/pixmint_bot/presentation/` | Colors, eye geometry, and orbital ring must match exactly. |
| **Domain Models** | `BotUserRole`, `ChatMessage`, `ChatSession` | Identical definitions | Serialization keys (`id`, `sessionId`, `content`, `sources`) are strictly frozen. |
| **Reasoning Engine** | Client-side fallback engine | Edge Worker pipeline (`worker/src/pixmint/pipeline.ts`) | Pipeline output schema (`PipelineExecutionResult`) must remain backwards compatible. |
| **Knowledge Store** | Markdown source files in `ARCHI-DRAFT-KNOWLEDGE-BASE/` | Inlined TypeScript chunks + D1 `knowledge_sources` | Chunks carry identical `docId`, `category`, and `allowedRoles`. |
| **Admin Control** | Standalone prototype UI | Production Next.js Admin Web `/bot` | 5-tab structure: Dashboard, Settings, Knowledge, Conversations, Insights. |

---

## 3. Authoritative Authentication & Role Governance Flow

Security strictly enforces server-derived role resolution:
1. Client acquires a Firebase ID token via Firebase Authentication.
2. Client transmits `Authorization: Bearer <idToken>` on every HTTP request.
3. Cloudflare Worker verifies token signature against Google's public JWKS (`https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`).
4. Worker queries the authoritative Cloudflare D1 `users` table using the verified token `sub` (UID) to retrieve `user.role`.
5. Worker assigns canonical role (`STUDIO_ADMIN`, `ADMIN`, `ENGINEER`, `DRAUGHTSMAN`, `STUDENT`).
6. If UID does not exist in D1 or has an unknown role, the request fails closed (`403 FORBIDDEN` or unauthenticated guest context). Client-supplied headers (e.g. `X-User-Role`) are never trusted.

---

## 4. Multi-Stage Retrieval & Knowledge Ingestion Pipeline

The knowledge retrieval engine enforces strict multi-signal relevance scoring:

1. **Role Access Filtering (Pre-Scoring):** Chunks whose `allowedRoles` array does not include the caller's server-resolved role are pruned *before* relevance computation, completely preventing cross-role data leaks.
2. **Deactivation Filtering:** Chunks marked inactive in administrative configurations are skipped.
3. **Multi-Signal Scoring:**
   - Exact query phrase match in `title` (+10.0), `content` (+8.0), or `sectionTitle` (+7.0).
   - Query token match in `title` (+3.5), `sectionTitle` (+2.5), `keywords` (+3.0).
   - Content term frequency scoring (+0.8 per occurrence, capped at 5).
4. **Relevance Threshold Evaluation:** Only chunks achieving a composite score $> 1.5$ are retained.
5. **Deduplication:** Selected chunks are grouped and formatted into clean `ChatSource` citation objects.

---

## 5. AI Provider Architecture & Deterministic Fallback

The backend provides a pluggable adapter abstraction (`worker/src/pixmint/ai/adapter.ts`):
- `local_grounded`: Controlled deterministic reasoning pipeline (`worker/src/pixmint/pipeline.ts`). Zero latency penalty, zero external API costs, 100% predictable compliance.
- `workers_ai`: Cloudflare Workers AI edge models (e.g., `@cf/meta/llama-3-8b-instruct`).
- `gemini`: Google Gemini Pro API via Interactions / Vertex REST endpoint.
- `openai`: OpenAI GPT-4o / GPT-4o-mini via standard ChatCompletions API.

### Failover Contract:
If an external cloud provider returns HTTP 429, 500, or times out after 8,000 ms, the adapter transparently falls back to `local_grounded`, recording a provider degradation metric in `system_telemetry` without dropping the user's conversation.

---

## 6. Real-Time Application Context Integration (Read-Only)

PIXMINT BOT is contextually integrated with ARCHI DRAFT business domains:
- **Project Oversight:** Engineers querying "What is the status of my review?" receive live project milestones filtered to projects where `engineer_id = uid`.
- **Assignment Acceptance:** Draughtsmen asking about pending tasks receive active items from `assignments WHERE draughtsman_id = uid`.
- **Student Academy Progress:** Students receive authoritative summaries from `student_progress WHERE student_id = uid`.

### Safety Invariants:
1. All database queries execute read-only `SELECT` statements.
2. The bot possesses zero mutation endpoints; it cannot approve drawings, change ownership, or modify database tables.
3. Any user request attempting to trigger a mutation via conversational injection is rejected by the `SECURITY_DENIAL` intent gate.

---

## 7. Known Architectural Limitations & Future Roadmap

1. **Embedding Vectors:** Dense vector search using Cloudflare Vectorize is architectural roadmap; currently keyword and multi-signal lexical matching operates with 100% benchmark precision.
2. **Live Web Browsing:** The bot is deliberately sandboxed and cannot access external internet pages, ensuring compliance with data privacy regulations.
3. **Session Archival Window:** Inactive sessions older than 90 days are archived per the data retention policy.

