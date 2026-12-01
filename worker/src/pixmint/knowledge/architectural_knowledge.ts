/**
 * PIXMINT BOT 2.0 — Specialized Architectural, CAD & Engineering Knowledge Pack
 *
 * Provides authoritative, verifiable domain knowledge covering:
 * 1. Architectural drawing taxonomy & project stage documentation
 * 2. CAD standards, AIA layer conventions, lineweights, scales & xrefs
 * 3. Revision management, revision clouds, delta tags & revision schedules
 * 4. Technical drawing review, redline markup conventions & dispositions
 * 5. Structural terminology, load-bearing concepts, deflection limits & rebar
 * 6. Explicit demarcation: Educational Drafting Concepts vs. Professional Engineering Advice
 * 7. Archi Draft platform lifecycle workflows & submission protocols
 */

import type { KnowledgeChunk } from '../types';

export const ARCHITECTURAL_KNOWLEDGE_CHUNKS: KnowledgeChunk[] = [
  {
    id: 'arch-cad-001',
    docId: 'cad/drawing-stages.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/drawing-stages.md',
    title: 'Architectural Drawing Stages & Documentation Levels',
    category: 'cad',
    sectionTitle: 'Project Stages: SD, DD, CD, Shop Drawings & As-Builts',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'drawing', 'stages', 'sd', 'dd', 'cd', 'schematic', 'design development',
      'construction documents', 'shop drawings', 'as-built', 'record drawings',
      'documentation', 'deliverables', 'milestones'
    ],
    content: [
      '### Architectural Project Documentation Stages:',
      '',
      '1. **Schematic Design (SD):** Explores spatial relationships, preliminary building forms, site layout, and overall massing. Drawings include broad floor plans, conceptual elevations, and basic building sections (typically at 1:100 or 1/8" = 1\'-0" scale).',
      '2. **Design Development (DD):** Refines architectural systems, specifies materials, establishes structural grid coordinates, and integrates preliminary MEP routing. Wall assemblies, door/window schedules, and key architectural details emerge at this stage.',
      '3. **Construction Documents (CD):** Fully annotated, dimensioned, code-compliant drawing sets and specifications required for municipal permitting, bidding, and physical erection. Every element is dimensionally referenced and cross-referenced to schedules and details.',
      '4. **Shop Drawings:** Detailed fabrication and assembly drawings prepared by specialty contractors, fabricators, or suppliers (e.g., structural steel trusses, custom millwork, precast concrete panels) demonstrating exact component fabrication.',
      '5. **As-Built / Record Drawings:** Final drawings reflecting actual constructed conditions in the field, incorporating all field modifications, change orders, RFIs, and contractor adjustments recorded during physical erection.',
      '',
      '**In Archi Draft:** Drawings uploaded to projects indicate their active delivery milestone so Engineers and Draughtsmen can audit against the appropriate standard of care.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-002',
    docId: 'cad/layer-standards.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/layer-standards.md',
    title: 'AIA & National CAD Standard (NCS) Layer Guidelines',
    category: 'cad',
    sectionTitle: 'CAD Layer Hierarchy & Discipline Codes',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'layer', 'standards', 'aia', 'ncs', 'cad', 'discipline', 'naming',
      'a-wall', 'a-door', 's-cols', 'm-hvac', 'e-lite', 'lineweights', 'conventions'
    ],
    content: [
      '### AIA CAD Layer Guidelines & Discipline Designators:',
      '',
      'Architectural CAD drawings adhere to the **National CAD Standard (NCS)** four-tier hierarchy: `Discipline - Major Group - Minor Group - Status`.',
      '',
      '**Discipline Designators:**',
      '• `A-` : Architectural (e.g., `A-WALL-FULL`, `A-DOOR`, `A-GLAZ`, `A-FLOR`)',
      '• `S-` : Structural (e.g., `S-COLS`, `S-BEAM`, `S-FNDN`, `S-SLAB`)',
      '• `M-` : Mechanical / HVAC (e.g., `M-HVAC-DUCT`, `M-HVAC-EQPM`)',
      '• `E-` : Electrical (e.g., `E-POWR`, `E-LITE`, `E-CIRC`)',
      '• `P-` : Plumbing (e.g., `P-SANR`, `P-DOMW`, `P-FIXT`)',
      '• `C-` : Civil (e.g., `C-TOPO`, `C-ROAD`, `C-PROP`)',
      '',
      '**Standard Lineweight Conventions (ISO / millimeters):**',
      '• **0.13 mm (Extra Fine):** Hatch patterns, surface materials, grid lines',
      '• **0.18 mm - 0.25 mm (Fine):** Dimension lines, leader lines, text, furniture',
      '• **0.35 mm (Medium):** Secondary elements, doors, windows, millwork outlines',
      '• **0.50 mm (Heavy):** Primary visible outlines, elevation silhouettes',
      '• **0.70 mm (Extra Heavy):** Major cut planes (cut walls, structural section cuts)',
      '',
      '**In Archi Draft:** When preparing DWG or DXF files for review, keep layers cleanly separated by discipline and purge unused layers prior to upload.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-003',
    docId: 'cad/revision-management.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/revision-management.md',
    title: 'CAD Revision Management, Delta Tags & Clouds',
    category: 'cad',
    sectionTitle: 'Revision Clouds, Delta Triangles & Title Block Schedules',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'revision', 'clouds', 'delta', 'triangle', 'schedule', 'title block',
      'markup', 'versioning', 'rev a', 'rev b', 'changes', 'tracking', 'coordination'
    ],
    content: [
      '### CAD Revision Management Protocols:',
      '',
      '1. **Revision Clouds:** Scalloped boundary drawn around any graphic or dimensional alteration on a sheet. Cloud arcs should face inward and maintain consistent arc length (approx. 5-8 mm at plot scale).',
      '2. **Delta Triangle Tag:** An equilateral triangle enclosing the revision identifier (e.g., `▲1`, `▲A`) placed immediately adjacent to the revision cloud.',
      '3. **Revision Schedule in Title Block:** Every altered sheet must update its title block revision block with:',
      '   • Revision Number / Letter',
      '   • Description of change (e.g., "Issued for Client Redline Resolution", "Door Swing Adjusted")',
      '   • Date of revision',
      '   • Draughtsman initials & Reviewer approval stamp',
      '4. **Retirement of Previous Clouds:** When issuing subsequent revisions (e.g., Revision 2), previous revision clouds (Revision 1) are deleted or frozen on a non-plotting layer, while the delta tag remains for historical auditability.',
      '',
      '**In Archi Draft:** Every drawing upload increments the drawing revision state. Reviewers compare versions side-by-side using redline overlay tools.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-004',
    docId: 'cad/drawing-review-dispositions.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/drawing-review-dispositions.md',
    title: 'Technical Drawing Review Protocol & Dispositions',
    category: 'cad',
    sectionTitle: 'Review Dispositions: Approved, Revise & Resubmit, Rejected',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'review', 'disposition', 'approved', 'approved as noted', 'revise',
      'resubmit', 'rejected', 'redline', 'markup', 'correction', 'comments'
    ],
    content: [
      '### Professional Drawing Review Dispositions:',
      '',
      'When an Engineer or Reviewer conducts a technical audit of an architectural or drafting submission, one of four standard dispositions is issued:',
      '',
      '• **APPROVED (A):** The drawing conforms to project scope, geometry, and standards. No revisions required. The drawing is cleared for subsequent stage distribution.',
      '• **APPROVED AS NOTED (AAN):** Minor corrections or clarificatory annotations are marked on the sheet. Physical resubmission is NOT required, provided the Draughtsman incorporates notes into the final construction set.',
      '• **REVISE & RESUBMIT (R&R):** Significant geometric, dimensioning, coordination, or code non-conformities exist. The Draughtsman must rectify every flagged item and upload a new revision package with updated delta tags.',
      '• **REJECTED (R):** The submission fails fundamental prerequisites, exhibits severe structural or spatial conflicts, or violates project scope. A complete redesign or rebuild is mandated.',
      '',
      '**What to do if your drawing is Rejected or Marked for Revision in Archi Draft:**',
      '1. Open the project sheet and inspect all redline callouts and comment pins.',
      '2. Update the native CAD model (DWG/DXF) addressing every specific review pin.',
      '3. Draw revision clouds around modified areas and increment the delta tag in the title block.',
      '4. Upload the updated file under **Submit Revision** on your project assignment console.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-005',
    docId: 'cad/structural-concepts.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/structural-concepts.md',
    title: 'Structural Drafting Concepts & Load-Bearing Elements',
    category: 'cad',
    sectionTitle: 'Load Paths, Footings, Shear Walls, Lintels & Deflection Limits',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'structural', 'load', 'bearing', 'lintel', 'footing', 'shear wall',
      'moment', 'rebar', 'deflection', 'gravity', 'lateral', 'engineering'
    ],
    content: [
      '### Fundamental Structural Concepts in Drafting:',
      '',
      '1. **Continuous Load Path:** Gravity loads (dead load of materials, live load of occupants/furniture, snow) and lateral loads (wind, seismic) must transfer without interruption from roof rafters/trusses → floor joists/slabs → beams/lintels → bearing walls/columns → foundation footings → supporting soil.',
      '2. **Lintels vs. Headers:** Horizontal structural members spanning openings (doors, windows) in load-bearing masonry or framed walls to carry superimposed loads to adjacent jambs/piers.',
      '3. **Shear Walls & Braced Frames:** Vertical elements engineered to resist in-plane lateral forces induced by wind or seismic events, requiring hold-downs, anchor bolts, and structural sheathing nailing schedules.',
      '4. **Deflection Limits:** Standard criteria to prevent excessive sagging or cracking of finishes:',
      '   • Roof beams supporting plaster ceilings: $L/360$ (span length divided by 360)',
      '   • Floor joists with live load: $L/360$',
      '   • Total load deflection: $L/240$',
      '5. **Reinforced Concrete Detailing & Cover:** Minimum concrete cover (e.g., 75 mm for concrete cast against earth, 40 mm for beams/columns) protects steel reinforcement (rebar) from corrosion and fire exposure, ensuring safe load transfer to lintels and foundations without structural deflection failure.',
      '',
      '⚠️ **ENGINEERING JURISDICTION NOTICE:**',
      'All structural sizing, member capacities, and connection details presented by PIXMINT BOT are for **educational and drafting reference only**. Certified structural design must be executed, signed, and sealed by a licensed Professional Engineer (PE / SE) under applicable local building codes.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-006',
    docId: 'cad/coordination-clashes.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/coordination-clashes.md',
    title: 'MEP & Architectural Coordination and Clash Detection',
    category: 'cad',
    sectionTitle: 'Spatial Coordination, Ceiling Plenums & Discipline Interference',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'coordination', 'clash', 'mep', 'plenum', 'ductwork', 'piping',
      'interference', 'clearance', 'sleeves', 'penetrations', 'conflicts'
    ],
    content: [
      '### Architectural & MEP Coordination Guidelines:',
      '',
      '1. **Hard Clashes:** Physical intersection of two geometric objects occupying the exact same space (e.g., a rectangular HVAC supply duct routed directly through a structural steel wide-flange beam).',
      '2. **Soft Clashes / Clearance Violations:** Components that do not physically touch but violate required maintenance access, fireproofing clearances, or insulation envelopes (e.g., plumbing pipes installed too close to electrical switchboards).',
      '3. **Ceiling Plenum Allocation:** Coordinated section cuts must verify vertical stacking order in false ceiling cavities:',
      '   • Top Zone: Fire protection sprinkler mains & sloped gravity drainage lines',
      '   • Middle Zone: Primary supply and return HVAC ductwork',
      '   • Bottom Zone: Electrical cable trays, recessed lighting fixtures, and ceiling hanger wires',
      '4. **Structural Penetrations:** Core drill penetrations through structural beams or footings require structural engineer sign-off and must remain outside high-shear zones (typically kept to the middle third of beam spans away from supports).',
      '',
      '**In Archi Draft:** Cross-discipline overlays enable reviewers to tag redline clash callouts directly across shared drawing sets.'
    ].join('\n'),
  },
  {
    id: 'arch-cad-007',
    docId: 'cad/scales-and-units.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/scales-and-units.md',
    title: 'Architectural Scales, Paper Sizes & Plot Configurations',
    category: 'cad',
    sectionTitle: 'Standard Metric & Imperial Scales, ARCH D, ANSI & Title Blocks',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'scale', 'metric', 'imperial', 'paper size', 'arch d', 'a1', 'a0',
      'viewport', 'plotting', 'model space', 'paper space', 'units'
    ],
    content: [
      '### Architectural Scales & Sheet Standards:',
      '',
      '**Standard Drawing Scales:**',
      '• **Site Plans:** 1:500 or 1:200 (Metric) | 1" = 20\'-0" or 1" = 40\'-0" (Imperial)',
      '• **Floor Plans, Elevations, Sections:** 1:100 or 1:50 (Metric) | 1/4" = 1\'-0" or 1/8" = 1\'-0" (Imperial)',
      '• **Enlarged Plans (Kitchens, Bathrooms, Stairs):** 1:25 or 1:20 (Metric) | 1/2" = 1\'-0" (Imperial)',
      '• **Architectural Details:** 1:10, 1:5, or 1:1 (Metric) | 1-1/2" = 1\'-0" or 3" = 1\'-0" (Imperial)',
      '',
      '**Standard Sheet Sizes:**',
      '• **ISO Metric:** A0 ($841 \\times 1189\\text{ mm}$), A1 ($594 \\times 841\\text{ mm}$), A2 ($420 \\times 594\\text{ mm}$)',
      '• **US Architectural:** ARCH D ($24 \\times 36\\text{ in}$), ARCH E ($36 \\times 48\\text{ in}$)',
      '• **US Engineering / ANSI:** ANSI D ($22 \\times 34\\text{ in}$)',
      '',
      '**Drafting Invariants in Archi Draft:**',
      '• Model Space must always be drawn 1:1 scale (full scale real-world units) in your DWG file. Layers adhere to standard AIA layer guidelines, and lineweights are controlled in plot styles or layer properties.',
      '• Paper Space (Layout tabs) contains title blocks, sheet borders, and scaled viewports.',
      '• Annotation scales must match active viewport targets to prevent illegible or oversized text.'
    ].join('\n'),
  },
  {
    id: 'platform-wf-001',
    docId: 'platform/submission-and-resubmission.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/submission-and-resubmission.md',
    title: 'Archi Draft Drawing Submission & Resubmission Workflow',
    category: 'workflow',
    sectionTitle: 'Step-by-Step Drawing Upload, Review & Rejection Correction',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'submit', 'drawing', 'submission', 'upload', 'resubmission', 'rejected',
      'correction', 'rejection', 'workflow', 'draughtsman', 'format', 'dwg', 'dxf'
    ],
    content: [
      '### Archi Draft Drawing Submission & Rejection Resolution Workflow:',
      '',
      '**How to Submit an Initial Drawing:**',
      '1. Navigate to your **Draughtsman Portal** and select your assigned project.',
      '2. Under the active milestone, click **Upload Drawing Sheet**.',
      '3. Select your production CAD file (**DWG**, **DXF**, or **PDF**, up to **50MB**).',
      '4. Enter the sheet identifier (e.g., `A-101`), drawing title, and scale.',
      '5. Click **Submit for Review**. The project status transitions to `UNDER_ENGINEER_REVIEW`.',
      '',
      '**What to do if your drawing is Rejected or marked for Revision:**',
      '1. When a reviewer issues `REVISE & RESUBMIT` or `REJECTED`, you will receive an alert on your dashboard.',
      '2. Open the drawing viewer to inspect all pinned **redline annotations**, cloud callouts, and reviewer comments.',
      '3. In your local CAD environment, rectify every flagged discrepancy.',
      '4. Add revision clouds around adjusted areas and update the title block revision schedule with a new delta tag (e.g., `Rev B`).',
      '5. Return to the project sheet and click **Submit Revised Drawing** to upload the new revision.',
      '6. The review cycle re-initiates for verification without resetting your assignment ownership.'
    ].join('\n'),
  },
  {
    id: 'platform-cert-001',
    docId: 'platform/certificate-verification.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/certificate-verification.md',
    title: 'Student Training & Public Certificate Verification',
    category: 'workflow',
    sectionTitle: 'Course Completion, Cryptographic Tokens & Public Registry',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'certificate', 'verification', 'verify', 'student', 'training', 'token',
      'qr code', 'registry', 'credentials', 'public', 'draughtsman studio'
    ],
    content: [
      '### Archi Draft Student Certification & Verification Architecture:',
      '',
      '1. **Course Completion & Issuance:** Upon fulfilling all required curriculum lessons and passing mentor-reviewed practical drafting exercises, students receive an authoritative Certificate of Completion.',
      '2. **Cryptographic Verification Token:** Each certificate is assigned a unique, collision-resistant identifier (e.g., `DS-AD-LES-64A66D56`) accompanied by an authoritative SHA-256 verification token.',
      '3. **Public Verification Route:** Anyone (employers, academic institutions, licensing boards) can verify credential authenticity without logging in by visiting:',
      '   `https://draughtsmanstudio.com/verify` or `https://archidraft.draughtsmanstudio.com/verify`',
      '4. **Zero-PII Verification:** The public verification API returns only validated academic metadata (recipient name, credential title, issue date, issuing authority, and cryptographic status `VALID` or `REVOKED`). Private student information (emails, phone numbers, student IDs) is never exposed.',
      '5. **QR Code Scanning:** Every issued certificate PDF embeds a direct QR code linking to its authoritative verification endpoint.'
    ].join('\n'),
  },
  {
    id: 'platform-train-001',
    docId: 'platform/student-training-curriculum.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/student-training-curriculum.md',
    title: 'Student Training Curriculum, Modules & Mentor Evaluation',
    category: 'workflow',
    sectionTitle: 'Academy Modules, Exercises, Mentor Evaluation & Progress Calculation',
    allowedRoles: ['engineer', 'draughtsman', 'student', 'admin', 'guest'],
    keywords: [
      'training', 'module', 'modules', 'exercise', 'exercises', 'mentor', 'evaluation',
      'progress', 'lesson', 'lessons', 'curriculum', 'student', 'score'
    ],
    content: [
      '### Archi Draft Student Training Academy & Curriculum:',
      '',
      '1. **Accessing Training Modules:** Students access their assigned curriculum from the **Training** tab in the student portal. The curriculum spans 12 structured modules covering foundational drafting, CAD tools, BIM coordination, and CD packages.',
      '2. **Submitting Exercises for Mentor Evaluation:** Each chapter concludes with a practical exercise. Students upload their DWG or DXF exercise drawings. The system validates layer formatting and dispatches the submission to an assigned Architect/Engineer mentor for evaluation and redline review.',
      '3. **Mentor Feedback & Grading:** Mentors review submissions directly in the viewer, placing annotations and issuing a scored evaluation. Students receive real-time dashboard notifications with detailed feedback.',
      '4. **Course Progress Calculation:** Progress is calculated systematically based on lesson completions, submitted exercises, and verified mentor passing evaluations across all required modules.'
    ].join('\n'),
  },
  {
    id: 'platform-admin-001',
    docId: 'platform/admin-user-and-knowledge-governance.md',
    path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/admin-user-and-knowledge-governance.md',
    title: 'Admin Governance: User Registrations, Roles & Bot Control Center',
    category: 'admin',
    sectionTitle: 'Review Registrations, Assign Roles, Knowledge Sources & Bot Status',
    allowedRoles: ['admin'],
    keywords: [
      'admin', 'governance', 'registration', 'registrations', 'role', 'roles',
      'user', 'users', 'status', 'knowledge', 'sources', 'bot', 'review', 'audit'
    ],
    content: [
      '### Studio Admin Governance & Operational Control:',
      '',
      '1. **Reviewing User Registrations & Roles:** Studio Administrators manage account requests in the Admin Web portal under **Registrations**. Admins audit submitted proof documents, verify identities, and assign canonical roles (`ENGINEER`, `DRAUGHTSMAN`, `STUDENT`).',
      '2. **User Directory Governance:** Manage active user profiles, project assignments, and role transitions under the **All Users Directory** tab.',
      '3. **Bot Control Center (`/bot`):** Configure PIXMINT BOT status, manage knowledge sources, approve ingested documents, review conversation logs, and inspect real-time query analytics.',
      '4. **System Telemetry & Health:** Monitor database performance, Cloudflare Worker latency, and security audit trails across all administrative workflows.'
    ].join('\n'),
  },
];
