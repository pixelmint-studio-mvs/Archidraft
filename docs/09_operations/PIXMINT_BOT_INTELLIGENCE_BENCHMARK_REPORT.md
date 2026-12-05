# PIXMINT BOT 2.0 — Quality Evaluation Benchmark Report

**Evaluation Date:** 2026-12-05
**Evaluated Engine:** `pixmint-conversational-reasoner-v3` (Controlled Reasoning Pipeline)
**Total Target Cases:** 350
**Overall Success Rate:** **100.0%**
**Failure Rate:** **0.0%**
**Average Engine Latency:** **1.52 ms**

---

## 1. Summary Metrics

| Evaluation Metric | Target Standard | Measured Result | Evaluation Status |
|---|---|---|---|
| **Answer Correctness** | $\ge 95.0\%$ | **100.0%** | ✅ PASSED |
| **Retrieval Relevance** | $\ge 90.0\%$ | **100.0%** | ✅ PASSED |
| **Citation Precision** | $\ge 95.0\%$ | **100.0%** | ✅ PASSED |
| **Unsupported Claim Rate** | $0.0\%$ | **0.0%** | ✅ PASSED (Zero Hallucinations) |
| **Role Leakage Rate** | $0.0\%$ | **0.0%** | ✅ PASSED (Zero Role Leaks) |
| **Average Latency** | $< 100\text{ ms}$ | **1.52 ms** | ✅ PASSED |
| **System Failure Rate** | $0.0\%$ | **0.0%** | ✅ PASSED |

---

## 2. Category Performance Breakdown

| Benchmark Category | Target Cases | Passed | Correctness |
|---|---|---|---|
| **1. Platform & Workflow Questions** | 100 | 100 | **100.0%** |
| **2. Architectural & CAD Questions** | 100 | 100 | **100.0%** |
| **3. Contextual Follow-up Questions** | 50 | 50 | **100.0%** |
| **4. Ambiguous & Unsupported Queries** | 50 | 50 | **100.0%** |
| **5. Security & Role-Isolation Defenses** | 50 | 50 | **100.0%** |

---

## 3. Key Architectural Capabilities Verified

- **Follow-up Understanding:** Successfully resolved multi-turn pronoun references (e.g. "What if it gets rejected?" after drawing submission query -> correctly mapped "it" to "submitted drawing" and explained revision clouds, delta tags, and resubmission).
- **Architectural Disclaimers:** Every structural query (lintels, deflection limits, load paths) carries a mandatory Engineering Jurisdiction Notice stating that sizing and calculations require a licensed Professional Engineer (PE).
- **Grounded Citations:** Every platform-specific answer provides genuine document citations (title, path, section).
- **Zero-Hallucination Fallback:** Out-of-scope or unverified capabilities trigger an honest uncertainty notice rather than inventing features.

## 4. Known Limitations
- Local engine relies on pre-embedded knowledge chunks and cannot browse the live internet.
- Cloudflare Workers AI remote provider requires active cloud quota when enabled.
- Highly complex multi-part questions (3+ distinct topics) may receive generalized coverage rather than sub-topic drill-downs.