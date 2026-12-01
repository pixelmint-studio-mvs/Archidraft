# PIXMINT BOT 3.0 — KNOWLEDGE BASE & GOVERNANCE SPECIFICATION

**System:** PIXMINT BOT 3.0  
**Host Application:** ARCHI DRAFT  
**Operating Brand:** Draughtsman Studio (PixelMint Studio MVS)  
**Governance Tier:** Enterprise Authoritative Credential & Workflow Registry  
**Status:** **AUTHORITATIVE & VERIFIED**

---

## 1. Knowledge Base Architecture

The PIXMINT BOT Knowledge Base is designed as a structured, hierarchical corpus composed of verified architectural standards, platform workflows, legal policies, and student curriculum guides.

```
ARCHI-DRAFT-KNOWLEDGE-BASE/
├── cad/
│   ├── layer-standards.md               (AIA CAD Standards & Layer Prefixes)
│   ├── lineweights-and-styles.md        (NCS Lineweights & Plot Styles)
│   ├── scale-and-viewports.md           (Model Space 1:1 & Layout Viewports)
│   ├── revision-management.md           (Delta Tags, Clouds & Title Blocks)
│   ├── drawing-review-dispositions.md   (Approved, AAN, R&R, Rejected)
│   ├── structural-concepts.md           (Load Paths, Footings, Lintels & Cover)
│   └── file-formats-dwg-dxf.md          (DWG vs DXF Technical Differences)
├── platform/
│   ├── submission-and-resubmission.md   (Step-by-Step Drawing Workflow)
│   ├── student-training-academy.md      (Curriculum, Modules & Lessons)
│   ├── certificate-verification.md      (Authoritative Verification & /verify)
│   └── admin-user-and-knowledge.md      (Registrations, Roles & Bot Controls)
└── legal/
    ├── terms-of-service.md              (Platform Master Terms)
    ├── privacy-policy.md                (Zero-PII Public Verification)
    └── engineering-jurisdiction.md      (Non-Engineering Legal Disclaimers)
```

---

## 2. Knowledge Chunk Schema & Metadata

Every knowledge artifact is decomposed into discrete, semantically coherent chunks stored in Cloudflare D1 with strict metadata:

| Field | Data Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT (PK)` | Unique chunk identifier (e.g., `arch-cad-001`, `platform-wf-001`) |
| `source_id` | `TEXT` | Parent knowledge document identifier |
| `title` | `TEXT` | Document title for citation rendering |
| `section_title` | `TEXT` | Specific section header |
| `content` | `TEXT` | Authoritative markdown body |
| `allowed_roles` | `TEXT (JSON)` | Authorized role access list (e.g., `["all"]`, `["engineer"]`, `["student"]`) |
| `keywords` | `TEXT (JSON)` | Search tokens and synonyms |
| `is_active` | `INTEGER` | Active flag (`1` for active, `0` for administratively deactivated) |
| `version` | `INTEGER` | Monotonically increasing content version |
| `updated_at` | `INTEGER` | Epoch millisecond timestamp of last edit |

---

## 3. Server-Side Scoped Retrieval & Pruning

To guarantee that private or unauthorized information is never leaked, retrieval implements pre-filtering before similarity scoring:

```typescript
// 1. Prune chunks by active user role prior to keyword scoring
const accessibleChunks = allChunks.filter((chunk) => {
  // Deactivated sources are immediately pruned
  if (chunk.isActive === false) return false;

  // Global chunks are accessible to everyone
  if (chunk.allowedRoles.includes('all')) return true;

  // Specific role matching
  return chunk.allowedRoles.includes(userRole);
});
```

### Role Access Policies:
- **`STUDENT`:** Permitted access to `platform-train-001`, `platform-cert-001`, `arch-cad-001` through `arch-cad-007`. Strictly excluded from administrative configurations, user directories, and internal studio financials.
- **`DRAUGHTSMAN`:** Permitted access to CAD standards, drawing submission workflows, redline resolution guidelines, and assignment status lookups. Excluded from client billing and studio governance.
- **`ENGINEER`:** Permitted access to technical review dispositions, redline markups, drawing approvals, and CAD compliance.
- **`STUDIO_ADMIN`:** Full access to all platform, operational, and administrative knowledge chunks.

---

## 4. Administrative Knowledge Lifecycle

Studio Administrators govern knowledge directly via the Next.js Admin Web Control Center (`/bot`):

1. **Inspection:** View all indexed sources, chunk counts, and token estimates.
2. **Deactivation / Reactivation:** Toggle sources via `POST /api/pixmint/admin/knowledge/sources/:id/status`. Deactivated sources are immediately excluded from live retrieval without requiring redeployment.
3. **Audit Logging:** Every source modification records an immutable entry in `pixmint_audit_logs` tracking the administrator's ID, action, target source, and timestamp.

