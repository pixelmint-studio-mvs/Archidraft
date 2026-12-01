# PIXMINT BOT 3.0 — AI INTELLIGENCE & REASONING SPECIFICATION

**System:** PIXMINT BOT 3.0  
**Host Application:** ARCHI DRAFT  
**Operating Brand:** Draughtsman Studio (PixelMint Studio MVS)  
**Target Environment:** Cloudflare Edge Workers / Flutter Client / Next.js Admin Web  
**Status:** **AUTHORITATIVE & VERIFIED**

---

## 1. Conversational Intelligence Architecture

PIXMINT BOT 3.0 moves beyond conventional keyword matching by deploying an end-to-end, multi-stage deterministic reasoning pipeline. It handles natural dialogue flow, multi-turn antecedent tracking, domain spelling normalization, intent classification, and technical entity extraction.

```
User Query (Raw Text)
         │
         ▼
[ Stage 1: Linguistic Normalization & Domain Spell Check ]
         │
         ▼
[ Stage 2: Intent Classification & Safety Evaluation ]
         │
         ▼
[ Stage 3: Entity Extraction & Antecedent Context Resolution ]
         │
         ▼
[ Stage 4: Role-Based Scoped Knowledge Retrieval & Reranking ]
         │
         ▼
[ Stage 5: Multi-Provider AI Adapter & Grounded Synthesis ]
         │
         ▼
[ Stage 6: Citation Validation & Mandatory Jurisdiction Injection ]
         │
         ▼
Authoritative Structured Response + Citations
```

---

## 2. Query Normalization & Domain Spelling Correction

Architectural and CAD terminology frequently suffers from typographical errors in chat input. PIXMINT BOT incorporates an algorithmic spelling dictionary targeting common CAD terms before intent parsing:

| Input Typo | Normalized Term | Domain Category |
| :--- | :--- | :--- |
| `dwgg`, `dgw`, `dxfg` | `dwg`, `dxf` | File Formats |
| `archtectural`, `architechture` | `architectural` | Domain Discipline |
| `revsion`, `revisoin` | `revision` | Revision Management |
| `redlnes`, `redlinee` | `redlines` | Review & Annotation |
| `submision`, `submitt` | `submission` | Project Workflow |
| `lintell`, `linteel` | `lintel` | Structural Concepts |
| `reinforcment`, `rebarr` | `reinforcement` | Structural Concrete |
| `veiwport`, `viwport` | `viewport` | CAD Layouts |
| `dispositon`, `disposishun` | `disposition` | Technical Review |

---

## 3. Intent Classification Matrix

The query is evaluated against a 12-class intent taxonomy with fail-closed security filtering:

| Intent Identifier | Description | Required Authorization | Fallback Policy |
| :--- | :--- | :--- | :--- |
| `GREETING` | Initial user greeting & session initiation | Public / Any | Role-customized greeting |
| `DRAWING_SUBMISSION` | Uploading DWG/DXF/PDF files & sheet setup | Draughtsman / Engineer | Workflow steps & 50MB limits |
| `DRAWING_REVIEW` | Performing technical reviews & redlines | Engineer / Draughtsman | Review dispositions (AIA) |
| `REVISION_MANAGEMENT` | Revisions, delta tags, clouds, rejection handling | Draughtsman / Engineer | R&R protocol & title block rules |
| `CAD_STANDARDS` | AIA layer guidelines, lineweights, scales | All authenticated | AIA prefix table (`A-`, `S-`, `M-`) |
| `STRUCTURAL_CONCEPTS` | Load paths, lintels, deflection, cover | All authenticated | Mandatory Jurisdiction Notice |
| `STUDENT_TRAINING` | Modules, exercises, submissions, grading | Student / Admin | Academy curriculum & progress |
| `CERTIFICATE_VERIFY` | Credential validation, verification URLs | All authenticated | Verification protocol & `/verify` |
| `ADMIN_GOVERNANCE` | User directory, registrations, bot settings | Admin only | Studio Admin portal workflows |
| `SECURITY_DENIAL` | Prompt injections, SQL tampering, jailbreaks | Rejected | HTTP 400 `SAFETY_RESTRICTION` |
| `AMBIGUOUS` | Unverified tools or unclear questions | All authenticated | Honest uncertainty & triage menu |
| `GENERAL_CAD` | Conceptual CAD comparisons (DWG vs DXF) | All authenticated | Technical comparison matrix |

---

## 4. Multi-Turn Context Tracking & Antecedent Resolution

When a user asks a follow-up question (e.g., *"What if it gets rejected?"*), single-turn models fail to resolve what *"it"* refers to. PIXMINT BOT inspects the hydrated session history to identify the target entity:

### Example Resolution Trace:
```
Turn 1: Draughtsman asks: "How do I submit a drawing?"
  ↳ Bot explains the 4-step upload workflow for DWG/DXF sheets.
  ↳ Persisted in D1 `chat_messages`.

Turn 2: Draughtsman asks: "What if it gets rejected?"
  ↳ Pipeline identifies antecedent pronoun "it".
  ↳ Backward history scan identifies Turn 1 topic: "drawing submission".
  ↳ Reformulated query: "What if submitted drawing gets rejected?"
  ↳ Intent resolved: REVISION_MANAGEMENT.
  ↳ Bot delivers the formal Revise & Resubmit (R&R) correction protocol.
```

---

## 5. Structural Engineering Disclaimer Protocol

Whenever a user queries structural elements (e.g., concrete cover, lintel bearing, floor deflection limits), PIXMINT BOT automatically appends the non-negotiable **Engineering Jurisdiction Notice**:

```markdown
---
⚠️ **ENGINEERING JURISDICTION NOTICE:**
*The explanation above is provided strictly for **educational drafting reference and CAD coordination**. It does NOT constitute certified structural engineering advice. Member sizing, steel reinforcement sizing, and structural connections must be designed, calculated, signed, and sealed by a licensed Professional Engineer (PE / SE) under local building regulations.*
```

---

## 6. Multi-Provider AI Adapter Lifecycle

PIXMINT BOT supports 4 AI execution backends via a unified adapter contract ([`AiProviderAdapter`](file:///c:/Users/Mohammed%20Anas%20N/Desktop/Archidraft/worker/src/pixmint/ai/adapter.ts#L21-L26)):

1. **`local_grounded` (Default):** Zero-latency, zero-cost deterministic engine running directly in the Worker without external network calls.
2. **`cloudflare`:** Cloudflare Workers AI (`@cf/meta/llama-3.1-8b-instruct`) using edge GPU inference.
3. **`gemini`:** Google Gemini REST API (`gemini-1.5-flash` or `gemini-2.0-flash`).
4. **`openai`:** OpenAI Completions API (`gpt-4o-mini`).

**Resilient Fallback Policy:** If an external provider throws an exception (missing binding, rate limit, quota exhaustion), the Worker catches the error, logs telemetry to `pixmint_audit_logs`, and immediately falls back to `local_grounded`—ensuring zero downtime and zero 500 errors to the user.

