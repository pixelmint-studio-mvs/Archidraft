# PIXMINT BOT 3.0 — UNIFIED REST API CONTRACT

**System:** PIXMINT BOT 3.0  
**Host Application:** ARCHI DRAFT  
**Operating Brand:** Draughtsman Studio (PixelMint Studio MVS)  
**Base URL:** `https://archi-draft-worker.imserratex.workers.dev` (Production) / `http://localhost:8787` (Local)  
**Status:** **AUTHORITATIVE & VERIFIED**

---

## 1. Authentication & Common Headers

All PIXMINT BOT endpoints (except public health & status) require standard Firebase Authentication Bearer tokens:

```http
Authorization: Bearer <Firebase_ID_Token>
Content-Type: application/json
Accept: application/json
```

---

## 2. Public Endpoints

### 2.1 Get Bot Health & Status
* **Endpoint:** `GET /api/pixmint/chat/status` (or alias `GET /api/chat/status`)
* **Auth:** Optional / Public
* **Response (200 OK):**
```json
{
  "status": "online",
  "version": "3.0.0",
  "provider": "local_grounded",
  "modelName": "pixmint-grounded-synthesizer-v3",
  "botEnabled": true,
  "maintenanceMode": false,
  "systemTime": 1794216600000
}
```

---

## 3. Authenticated Chat Endpoints

### 3.1 Get Role-Based Prompt Suggestions
* **Endpoint:** `GET /api/pixmint/chat/suggestions` (or alias `GET /api/chat/suggestions`)
* **Auth:** Required (Student, Draughtsman, Engineer, Admin)
* **Response (200 OK):**
```json
[
  {
    "id": "sug-1",
    "question": "How do I review a drawing?",
    "category": "workflow",
    "targetRole": "engineer"
  },
  {
    "id": "sug-2",
    "question": "What are the standard review dispositions?",
    "category": "workflow",
    "targetRole": "engineer"
  }
]
```

### 3.2 Create or Retrieve Conversation Session
* **Endpoint:** `POST /api/pixmint/chat/sessions` (or alias `POST /api/chat/sessions`)
* **Auth:** Required
* **Request Body:**
```json
{
  "role": "engineer",
  "sessionId": "optional-existing-session-uuid",
  "newSession": false
}
```
* **Response (201 Created):**
```json
{
  "id": "sess-b230e5e4-5bdb-49ca-9527-27571c2a6d40",
  "userId": "usr-engineer-e2e",
  "userRole": "engineer",
  "title": "New Conversation",
  "isArchived": false,
  "createdAt": 1794216629000,
  "updatedAt": 1794216629000
}
```

### 3.3 List User Sessions
* **Endpoint:** `GET /api/pixmint/chat/sessions` (or alias `GET /api/chat/sessions`)
* **Auth:** Required (Returns only sessions belonging to calling UID)
* **Response (200 OK):** Array of `ChatSession` objects.

### 3.4 Get Session Messages (Conversation Restoration)
* **Endpoint:** `GET /api/pixmint/chat/sessions/:id/messages` (or alias `GET /api/chat/sessions/:id/messages`)
* **Auth:** Required (Strict ownership isolation; returns 404 for other users)
* **Response (200 OK):**
```json
[
  {
    "id": "msg-1",
    "sessionId": "sess-uuid",
    "userId": "usr-uuid",
    "sender": "user",
    "content": "How do I complete a training module?",
    "createdAt": 1794216600000
  },
  {
    "id": "msg-2",
    "sessionId": "sess-uuid",
    "userId": "usr-uuid",
    "sender": "bot",
    "content": "To complete a training module...",
    "sources": [
      {
        "title": "Archi Draft Student Training Academy",
        "path": "ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/student-training-academy.md",
        "section": "Curriculum Modules, Drawing Exercises & Certification",
        "category": "student"
      }
    ],
    "modelName": "pixmint-grounded-synthesizer-v3",
    "latencyMs": 8,
    "createdAt": 1794216601000
  }
]
```

### 3.5 Send Message (Grounded AI Reasoning)
* **Endpoint:** `POST /api/pixmint/chat/sessions/:id/messages` (or alias `POST /api/chat/sessions/:id/messages`)
* **Auth:** Required
* **Request Body:**
```json
{
  "content": "What is the required concrete cover for structural slab reinforcement?",
  "role": "engineer",
  "history": []
}
```
* **Response (200 OK):** `ChatMessage` object containing grounded answer, citations, and legal disclaimers.

### 3.6 Submit User Feedback
* **Endpoint:** `POST /api/pixmint/chat/feedback` (or alias `POST /api/chat/feedback`)
* **Auth:** Required
* **Request Body:**
```json
{
  "sessionId": "sess-uuid",
  "messageId": "msg-uuid",
  "rating": 1,
  "feedbackText": "Very helpful explanation of revision cloud protocols."
}
```
* **Response (200 OK):**
```json
{
  "success": true,
  "feedbackId": "fb-uuid",
  "message": "Feedback recorded successfully."
}
```

### 3.7 Archive Session
* **Endpoint:** `PATCH /api/pixmint/chat/sessions/:id/archive`
* **Auth:** Required
* **Response (200 OK):** `{ "success": true, "isArchived": true }`

---

## 4. Administration Endpoints (`/api/pixmint/admin/*`)

*All admin routes enforce server-side Studio Admin role validation (403 Forbidden for non-admins).*

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/pixmint/admin/health` | Comprehensive engine health, database telemetry & latencies |
| `GET` | `/api/pixmint/admin/analytics` | Message volume, session counts, resolution rate, top queries |
| `GET` | `/api/pixmint/admin/config` | Read runtime AI provider, temperature, maintenance mode |
| `POST` | `/api/pixmint/admin/config` | Update runtime configuration & record audit log |
| `GET` | `/api/pixmint/admin/knowledge/sources` | List all indexed knowledge documents and active statuses |
| `POST` | `/api/pixmint/admin/knowledge/sources/:id/status` | Activate or deactivate knowledge source in live retrieval |
| `GET` | `/api/pixmint/admin/feedback` | Inspect user satisfaction ratings and comment text |
| `GET` | `/api/pixmint/admin/unanswered` | Inspect questions where knowledge gaps triggered fallbacks |
| `GET` | `/api/pixmint/admin/audit-logs` | Immutable audit trail of administrator modifications |
| `GET` | `/api/pixmint/admin/question-analytics` | Aggregated query frequencies and failure ratios |

