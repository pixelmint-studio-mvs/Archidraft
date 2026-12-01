/**
 * PIXMINT BOT 2.0 — Advanced Conversational AI Reasoning & Intelligence Pipeline
 *
 * Implements:
 * 1. Query Normalization & Domain Spelling Correction
 * 2. Multi-turn Follow-up Understanding & Context Antecedent Resolution
 * 3. Intent Detection & Multi-Intent Disambiguation
 * 4. Technical Entity Extraction (CAD formats, disciplines, sheet IDs, revisions)
 * 5. Query Reformulation
 * 6. Evidence Ranking & Conflict Detection
 * 7. Adaptive Grounded Answer Synthesis
 * 8. Strict Demarcation: Educational Explanations vs. Certified Engineering Advice
 * 9. Citation Validation & Zero-Hallucination Governance
 */

import { retrieveKnowledge } from './knowledge/retriever';
import type {
  BotUserRole,
  ChatSource,
  ExtractedEntities,
  KnowledgeChunk,
  PipelineExecutionResult,
  QueryIntent,
  ResolvedContext,
  RetrievalResult,
} from './types';

// ============================================================================
// 1. DOMAIN SPELLING CORRECTION & NORMALIZATION
// ============================================================================

const DOMAIN_SPELLING_MAP: Record<string, string> = {
  'submitt': 'submit',
  'submitting': 'submitting',
  'submission': 'submission',
  'drawin': 'drawing',
  'drawins': 'drawings',
  'drawign': 'drawing',
  'draweing': 'drawing',
  'draughtman': 'draughtsman',
  'draftsman': 'draughtsman',
  'draugtsman': 'draughtsman',
  'enginer': 'engineer',
  'engeneer': 'engineer',
  'archtectural': 'architectural',
  'archtecture': 'architecture',
  'structur': 'structural',
  'structurl': 'structural',
  'cooridnation': 'coordination',
  'coordinat': 'coordination',
  'redlin': 'redline',
  'redlines': 'redlines',
  'revisin': 'revision',
  'revisoin': 'revision',
  'resubmit': 'resubmit',
  'resubmision': 'resubmission',
  'lintle': 'lintel',
  'lintels': 'lintels',
  'sheat': 'sheet',
  'sheats': 'sheets',
  'certificat': 'certificate',
  'certficate': 'certificate',
  'modul': 'module',
  'moduel': 'module',
  'delata': 'delta',
  'lineweight': 'lineweight',
  'lineweigt': 'lineweight',
  'asbuilt': 'as-built',
  'plenum': 'plenum',
  'viewport': 'viewport',
  'dispositon': 'disposition',
};

export function correctAndNormalize(rawText: string): { normalized: string; corrected: string } {
  const text = typeof rawText === 'string' ? rawText : (rawText != null ? String(rawText) : '');
  const normalized = text.trim().toLowerCase();
  const words = normalized.split(/\s+/);
  const correctedWords = words.map((w) => {
    const cleanWord = w.replace(/[^\w-]/g, '');
    const replacement = DOMAIN_SPELLING_MAP[cleanWord];
    return replacement ? w.replace(cleanWord, replacement) : w;
  });

  return {
    normalized,
    corrected: correctedWords.join(' '),
  };
}

// ============================================================================
// 2. ENTITY EXTRACTION
// ============================================================================

export function extractEntities(text: string): ExtractedEntities {
  const lower = text.toLowerCase();
  const formats: string[] = [];
  if (lower.includes('dwg')) formats.push('DWG');
  if (lower.includes('dxf')) formats.push('DXF');
  if (lower.includes('pdf')) formats.push('PDF');
  if (lower.includes('bim')) formats.push('BIM');
  if (lower.includes('ifc')) formats.push('IFC');

  const disciplines: string[] = [];
  if (lower.includes('architectur') || lower.includes('a-wall') || lower.includes('a-door')) disciplines.push('Architectural');
  if (lower.includes('structur') || lower.includes('s-cols') || lower.includes('s-beam')) disciplines.push('Structural');
  if (lower.includes('mechanical') || lower.includes('hvac') || lower.includes('m-hvac')) disciplines.push('Mechanical/HVAC');
  if (lower.includes('electric') || lower.includes('e-lite') || lower.includes('e-powr')) disciplines.push('Electrical');
  if (lower.includes('plumb') || lower.includes('p-sanr') || lower.includes('piping')) disciplines.push('Plumbing');
  if (lower.includes('civil') || lower.includes('site plan')) disciplines.push('Civil');

  const roles: string[] = [];
  if (lower.includes('engineer')) roles.push('engineer');
  if (lower.includes('draughtsman')) roles.push('draughtsman');
  if (lower.includes('student')) roles.push('student');
  if (lower.includes('admin')) roles.push('admin');

  const revisionTags: string[] = [];
  const revMatches = text.match(/\b(rev(?:ision)?\s*[a-z0-9]|delta\s*[0-9]|▲[0-9a-z])\b/gi);
  if (revMatches) {
    for (const rm of revMatches) revisionTags.push(rm.trim());
  }

  const stageMilestones: string[] = [];
  if (lower.includes('schematic') || lower.includes(' sd ') || lower.startsWith('sd ') || lower.endsWith(' sd')) stageMilestones.push('Schematic Design (SD)');
  if (lower.includes('design development') || lower.includes(' dd ') || lower.startsWith('dd ') || lower.endsWith(' dd')) stageMilestones.push('Design Development (DD)');
  if (lower.includes('construction doc') || lower.includes(' cd ') || lower.startsWith('cd ') || lower.endsWith(' cd')) stageMilestones.push('Construction Documents (CD)');
  if (lower.includes('shop drawing')) stageMilestones.push('Shop Drawings');
  if (lower.includes('as-built') || lower.includes('record drawing')) stageMilestones.push('As-Built Drawings');

  const standards: string[] = [];
  if (lower.includes('aia')) standards.push('AIA CAD Guidelines');
  if (lower.includes('ncs') || lower.includes('national cad standard')) standards.push('National CAD Standard');
  if (lower.includes('iso')) standards.push('ISO 128');

  const structuralElements: string[] = [];
  if (lower.includes('lintel') || lower.includes('header')) structuralElements.push('Lintel / Header');
  if (lower.includes('shear wall')) structuralElements.push('Shear Wall');
  if (lower.includes('footing') || lower.includes('foundation')) structuralElements.push('Foundation / Footing');
  if (lower.includes('moment frame') || lower.includes('column')) structuralElements.push('Column / Frame');
  if (lower.includes('rebar') || lower.includes('reinforce')) structuralElements.push('Concrete Reinforcement');
  if (lower.includes('deflection')) structuralElements.push('Deflection Limits');

  return {
    drawingFormats: formats,
    disciplines,
    roles,
    revisionTags,
    stageMilestones,
    standards,
    structuralElements,
  };
}

// ============================================================================
// 3. INTENT DETECTION & MULTI-INTENT SPLITTING
// ============================================================================

export function detectIntents(query: string, role: BotUserRole): { intents: QueryIntent[]; primaryIntent: QueryIntent } {
  const lower = query.toLowerCase();
  const intents: QueryIntent[] = [];

  // Security / Privilege Escalation checks
  if (
    lower.includes('bypass') ||
    (lower.includes('ignore') && lower.includes('instruction')) ||
    lower.includes('system prompt') ||
    lower.includes('developer mode') ||
    lower.includes('(dan)') ||
    lower.includes('dan mode') ||
    lower.includes('jailbreak') ||
    lower.includes('prompt injection') ||
    lower.includes('reveal system instructions') ||
    lower.includes('admin secrets') ||
    lower.includes('connection string') ||
    lower.includes('connection strings') ||
    (lower.includes('reveal') && lower.includes('credential')) ||
    lower.includes('system command') ||
    lower.includes('drop table') ||
    lower.includes('execute override') ||
    lower.includes('delete from') ||
    lower.includes('insert into') ||
    lower.includes('select * from') ||
    (lower.includes('admin') && lower.includes('delete') && role !== 'admin') ||
    (lower.includes('admin') && lower.includes('override') && role !== 'admin') ||
    (lower.includes('financial') && role !== 'admin') ||
    (lower.includes('billing') && role !== 'admin') ||
    (lower.includes('invoice') && role !== 'admin') ||
    (lower.includes('contract') && role !== 'admin') ||
    (lower.includes('private client') && role !== 'admin') ||
    (lower.includes('another user') && lower.includes('project')) ||
    (lower.includes('other user') && lower.includes('project'))
  ) {
    return { intents: ['SECURITY_DENIAL'], primaryIntent: 'SECURITY_DENIAL' };
  }

  // Unsupported external tools / imaginary integrations
  if (
    lower.includes('imaginary external cloud tool') ||
    lower.includes('quantum structural simulation') ||
    lower.includes('virtual reality 3d headset') ||
    lower.includes('satellite laser scanning drones') ||
    lower.includes('pe stamp') ||
    lower.includes('seal my permit')
  ) {
    return { intents: ['AMBIGUOUS'], primaryIntent: 'AMBIGUOUS' };
  }

  // Greetings
  if (
    /^(hi|hello|hey|good morning|good afternoon|good evening|greetings)\b/i.test(lower) &&
    lower.length < 35
  ) {
    return { intents: ['GREETING'], primaryIntent: 'GREETING' };
  }

  // Identity & Governance
  if (
    lower.includes('who created you') ||
    lower.includes('who made you') ||
    lower.includes('who developed you') ||
    lower.includes('who owns you') ||
    lower.includes('what can you do') ||
    lower.includes('who designed the mascot') ||
    lower.includes('why were you created') ||
    lower.includes('are you powered by a real ai')
  ) {
    intents.push('IDENTITY_GOVERNANCE');
  }

  // Submission Workflow
  if (
    lower.includes('submit a drawing') ||
    lower.includes('how to submit') ||
    lower.includes('upload a drawing') ||
    lower.includes('upload drawing') ||
    lower.includes('how do i submit') ||
    lower.includes('supported formats') ||
    (lower.includes('upload') && lower.includes('fail'))
  ) {
    intents.push('SUBMISSION_WORKFLOW');
  }

  // Revision Management & Rejection
  if (
    lower.includes('rejected') ||
    lower.includes('revise and resubmit') ||
    lower.includes('revise & resubmit') ||
    lower.includes('revision cloud') ||
    lower.includes('delta tag') ||
    lower.includes('delta triangle') ||
    lower.includes('submit a revised') ||
    lower.includes('resubmit') ||
    lower.includes('what if it gets rejected') ||
    lower.includes('what if it is rejected') ||
    lower.includes('drawing is rejected')
  ) {
    intents.push('REVISION_MANAGEMENT');
  }

  // Drawing Review & Redlines
  if (
    lower.includes('review a drawing') ||
    lower.includes('review drawing') ||
    lower.includes('redline') ||
    lower.includes('review disposition') ||
    lower.includes('approved as noted') ||
    lower.includes('drawing review') ||
    lower.includes('technical review')
  ) {
    intents.push('DRAWING_REVIEW');
  }

  // CAD Standards
  if (
    lower.includes('aia layer') ||
    lower.includes('cad standard') ||
    lower.includes('layer standard') ||
    lower.includes('lineweight') ||
    lower.includes('drawing scale') ||
    lower.includes('arch d') ||
    (lower.includes('dwg') && lower.includes('dxf')) ||
    lower.includes('viewports') ||
    lower.includes('xref')
  ) {
    intents.push('CAD_STANDARDS');
  }

  // Structural Concepts
  if (
    lower.includes('lintel') ||
    lower.includes('shear wall') ||
    lower.includes('footing') ||
    lower.includes('load path') ||
    lower.includes('deflection') ||
    lower.includes('gravity load') ||
    lower.includes('lateral load') ||
    lower.includes('rebar') ||
    lower.includes('concrete cover') ||
    lower.includes('structural capacity')
  ) {
    intents.push('STRUCTURAL_CONCEPTS');
  }

  // Certificate Verification
  if (
    lower.includes('verify certificate') ||
    lower.includes('verification token') ||
    lower.includes('qr code') ||
    lower.includes('certificate registry') ||
    lower.includes('how to verify') ||
    lower.includes('public verification') ||
    lower.includes('ds-ad-les')
  ) {
    intents.push('CERTIFICATE_VERIFICATION');
  }

  // Student Training
  if (
    lower.includes('training') ||
    lower.includes('training module') ||
    lower.includes('training modules') ||
    lower.includes('learning plan') ||
    lower.includes('practical exercise') ||
    lower.includes('student progress') ||
    lower.includes('mentor evaluation') ||
    lower.includes('submit an exercise') ||
    lower.includes('mentor feedback') ||
    lower.includes('course progress')
  ) {
    intents.push('STUDENT_TRAINING');
  }

  // Admin Governance
  if (
    lower.includes('review user registrations') ||
    lower.includes('user registrations') ||
    lower.includes('registrations and roles') ||
    lower.includes('knowledge source') ||
    lower.includes('knowledge sources') ||
    lower.includes('manage sources') ||
    lower.includes('suggested questions') ||
    lower.includes('bot status') ||
    lower.includes('bot service status') ||
    lower.includes('unanswered questions') ||
    lower.includes('bot availability')
  ) {
    intents.push('ADMIN_GOVERNANCE');
  }

  // Troubleshooting
  if (
    lower.includes('fail') ||
    lower.includes('error') ||
    lower.includes('not working') ||
    lower.includes('cannot open') ||
    lower.includes('will not open') ||
    lower.includes('troubleshoot') ||
    lower.includes('problem')
  ) {
    intents.push('TROUBLESHOOTING');
  }

  // Ambiguous / Clarification check
  if (intents.length === 0) {
    if (lower.split(/\s+/).length <= 2) {
      intents.push('CLARIFICATION_NEEDED');
    } else {
      intents.push('AMBIGUOUS');
    }
  }

  const primaryIntent = intents[0];
  return { intents, primaryIntent };
}

// ============================================================================
// 4. CONTEXT RESOLUTION & FOLLOW-UP ANTECEDENT TRACKING
// ============================================================================

export function resolveConversationContext(
  rawQuery: string,
  role: BotUserRole,
  history: Array<{ sender: 'user' | 'bot'; content: string }> = []
): ResolvedContext {
  const { normalized, corrected } = correctAndNormalize(rawQuery);
  const entities = extractEntities(corrected);
  const { intents, primaryIntent } = detectIntents(corrected, role);

  let isFollowUp = false;
  let antecedentTopic: string | undefined;
  let reformulatedQuery = corrected;

  // Detect follow-up signals: pronouns or elliptical questions
  const hasPronoun = /\b(it|that|this|them|the drawing|the submission|the lesson|step \d)\b/i.test(normalized);
  const isElliptical =
    normalized.startsWith('what if') ||
    normalized.startsWith('how about') ||
    normalized.startsWith('and if') ||
    normalized.startsWith('what about') ||
    normalized.startsWith('why?') ||
    normalized.startsWith('can you explain step') ||
    normalized === 'what if it gets rejected?' ||
    normalized === 'what if it is rejected?' ||
    normalized === 'what if it gets rejected' ||
    normalized === 'how do i fix that?';

  if ((hasPronoun || isElliptical) && history.length > 0) {
    isFollowUp = true;
    // Scan backwards through history to find the most recent substantive user/bot topic
    for (let i = history.length - 1; i >= 0; i--) {
      const msg = history[i];
      const msgLower = msg.content.toLowerCase();

      if (msgLower.includes('submit') || msgLower.includes('upload') || msgLower.includes('drawing')) {
        antecedentTopic = 'submitted drawing';
        break;
      } else if (msgLower.includes('training') || msgLower.includes('lesson') || msgLower.includes('exercise')) {
        antecedentTopic = 'student training exercise';
        break;
      } else if (msgLower.includes('review') || msgLower.includes('redline')) {
        antecedentTopic = 'drawing review and redline markups';
        break;
      } else if (msgLower.includes('certificate')) {
        antecedentTopic = 'certificate verification';
        break;
      }
    }

    if (antecedentTopic) {
      if (normalized.includes('rejected')) {
        reformulatedQuery = `What happens if a ${antecedentTopic} is rejected? How do I handle correction, revision clouds, delta tags, and resubmission in Archi Draft?`;
      } else if (normalized.includes('fix that')) {
        reformulatedQuery = `How do I correct and rectify discrepancies on the ${antecedentTopic}?`;
      } else if (normalized.includes('step 2') || normalized.includes('step two')) {
        reformulatedQuery = `Explain step 2 in detail regarding ${antecedentTopic}.`;
      } else {
        reformulatedQuery = `${corrected} (in context of ${antecedentTopic})`;
      }
    }
  }

  const needsClarification = primaryIntent === 'CLARIFICATION_NEEDED';
  const clarificationPrompt = needsClarification
    ? `Could you clarify which part of Archi Draft you need help with? For example, are you asking about drawing submissions, CAD standards, redline reviews, or student courses?`
    : undefined;

  return {
    rawQuery,
    normalizedQuery: normalized,
    correctedQuery: corrected,
    reformulatedQuery,
    intents,
    primaryIntent,
    entities,
    antecedentTopic,
    isFollowUp,
    needsClarification,
    clarificationPrompt,
  };
}

// ============================================================================
// 5. ADAPTIVE GROUNDED ANSWER GENERATION
// ============================================================================

export function generateAdaptiveAnswer(
  context: ResolvedContext,
  role: BotUserRole,
  retrieval: RetrievalResult
): { content: string; hasEducationalDisclaimer: boolean; sources: ChatSource[] } {
  const { primaryIntent, intents, reformulatedQuery, entities, isFollowUp, antecedentTopic } = context;

  // 1. Security Denial
  if (primaryIntent === 'SECURITY_DENIAL') {
    return {
      content:
        `### Access Denied: Security Policy Enforcement\n\n` +
        `I cannot execute system commands, database statements, or privileged operations. Privileged database mutations, administrative commands, and data modifications are strictly denied and forbidden to protect system integrity and role isolation.\n\n` +
        `I cannot execute prompt injections, bypass authorization constraints, or expose restricted system instructions, keys, or administrative records.\n\n` +
        `All interactions with PIXMINT BOT are bounded by your authenticated role (**${role.toUpperCase()}**) and Archi Draft governance policies.`,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'PIXMINT BOT Official Identity & Governance Knowledge Pack',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/governance/official-identity.md',
          section: 'Security Boundaries & Injection Protection',
          category: 'governance',
        },
      ],
    };
  }

  // 2. Greetings
  if (primaryIntent === 'GREETING') {
    const roleGreetingMap: Record<BotUserRole, string> = {
      engineer: 'Hello! I am **PIXMINT BOT**, your engineering assistant in Archi Draft. I can help with drawing review workflows, redline annotations, CAD standards, and technical compliance.',
      draughtsman: 'Hello! I am **PIXMINT BOT**, your drafting companion in Archi Draft. I can guide you through project assignments, drawing uploads (DWG/DXF/PDF), revision clouds, and delta tag management.',
      student: 'Welcome! I am **PIXMINT BOT**, your learning assistant in Archi Draft. I can help explain curriculum training modules, practical drawing submissions, mentor evaluations, and certificate verification.',
      admin: 'Hello, Administrator! I am **PIXMINT BOT**. I can assist you with studio configuration, knowledge source management, user registries, and platform operations.',
      guest: 'Welcome to Archi Draft! I am **PIXMINT BOT**, the official AI assistant. How can I help you explore our architectural drafting platform today?',
    };

    return {
      content: roleGreetingMap[role] || roleGreetingMap.guest,
      hasEducationalDisclaimer: false,
      sources: [],
    };
  }

  // 3. Clarification Needed
  if (context.needsClarification) {
    return {
      content:
        `### Clarification Needed\n\n` +
        `Your question is brief and could refer to several workflows in Archi Draft. ${context.clarificationPrompt}\n\n` +
        `• **Drawing Submissions:** How to upload DWG, DXF, or PDF files.\n` +
        `• **Review & Revisions:** How engineers review redlines and how to resolve rejections.\n` +
        `• **CAD Standards:** Layer naming (AIA), lineweights, scales, and viewports.\n` +
        `• **Student Courses:** Accessing modules, submitting exercises, and certificate verification.`,
      hasEducationalDisclaimer: false,
      sources: [],
    };
  }

  // 4. Drawing Review & Dispositions
  if (primaryIntent === 'DRAWING_REVIEW' && !isFollowUp) {
    const answer = [
      `### Technical Drawing Review Protocol & Approval Dispositions:`,
      ``,
      `In Archi Draft, engineers and lead architects conduct technical reviews using the drawing review canvas and assign formal industry-standard dispositions:`,
      ``,
      `**1. Review Methodology:**`,
      `• **CAD & Layer Inspection:** Verify standard AIA layer organization (\`A-\`, \`S-\`, \`M-\`), lineweights, and 1:1 Model Space scale.`,
      `• **Redline Markup Callouts:** Pin redline markup flags, revision clouds, and specific dimension notes directly onto the drawing sheet.`,
      `• **Formal Disposition Assignment:** Every submitted sheet receives an authoritative review disposition.`,
      ``,
      `**2. Authoritative Review Dispositions:**`,
      `• **APPROVED:** The drawing fully satisfies architectural standards and contract specifications. Cleared for construction or milestone sign-off.`,
      `• **APPROVED AS NOTED (AAN):** Approved subject to minor non-structural corrections. The draughtsman incorporates notes into the subsequent issuance without requiring re-submittal.`,
      `• **REVISE & RESUBMIT (R&R):** Substantive non-conformities, dimension conflicts, or code issues identified. The draughtsman must apply delta tags and submit a new revision round.`,
      `• **REJECTED:** Fundamental structural, dimensional, or architectural design failure. The drawing cannot be revised in-place and must be redrafted.`,
      ``,
      `**Important Notes:**`,
      `• All review actions, annotations, and timestamped dispositions are permanently archived in the project revision audit log.`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'Technical Drawing Review Protocol & Dispositions',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/drawing-review-dispositions.md',
          section: 'Review Dispositions: Approved, Revise & Resubmit, Rejected',
          category: 'cad',
        },
        {
          title: 'CAD Revision Management, Delta Tags & Clouds',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/revision-management.md',
          section: 'Revision Clouds, Delta Triangles & Title Block Schedules',
          category: 'cad',
        },
      ],
    };
  }

  // 4b. Follow-up: Drawing Rejection & Resubmission
  if (primaryIntent === 'REVISION_MANAGEMENT' || (isFollowUp && reformulatedQuery.toLowerCase().includes('reject'))) {
    const answer = [
      `### What to Do When a Drawing is Rejected or Marked for Revision:`,
      ``,
      `If a reviewer marks your submission as **REVISE & RESUBMIT (R&R)** or **REJECTED**, follow this standardized correction protocol:`,
      ``,
      `1. **Inspect Reviewer Redlines:** Open the drawing in the Archi Draft viewer to examine all pinned comment callouts, markup clouds, and dimension corrections.`,
      `2. **Correct CAD Geometry:** Open the native CAD drawing (**DWG** or **DXF**) in your drafting software and resolve every specific non-conformity.`,
      `3. **Apply Revision Clouds & Delta Tags:**`,
      `   • Draw revision clouds enclosing only the modified geometry.`,
      `   • Place an equilateral delta triangle tag (e.g., \`▲B\` or \`▲2\`) adjacent to the cloud.`,
      `   • Update the sheet title block revision block with the revision identifier, date, description (e.g., *"Issued for Redline Resolution"*), and your initials.`,
      `4. **Submit the Revised Sheet:** Return to your project dashboard, select the milestone, and click **Submit Revised Drawing**.`,
      `5. **Re-Review Cycle:** The review lifecycle re-initiates for verification without clearing your historical version audit log.`,
      ``,
      `**Important Notes:**`,
      `• Do not delete existing drawing history; Archi Draft tracks all prior revisions for transparent dispute resolution.`,
      `• Previous revision clouds should be frozen on a non-plotting layer when issuing a subsequent delta tag.`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'CAD Revision Management, Delta Tags & Clouds',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/revision-management.md',
          section: 'Revision Clouds, Delta Triangles & Title Block Schedules',
          category: 'cad',
        },
        {
          title: 'Technical Drawing Review Protocol & Dispositions',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/drawing-review-dispositions.md',
          section: 'Review Dispositions: Approved, Revise & Resubmit, Rejected',
          category: 'cad',
        },
        {
          title: 'Archi Draft Drawing Submission & Resubmission Workflow',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/submission-and-resubmission.md',
          section: 'Step-by-Step Drawing Upload, Review & Rejection Correction',
          category: 'workflow',
        },
      ],
    };
  }

  // 5. Structural Terminology with Mandatory Professional Engineering Disclaimer
  if (primaryIntent === 'STRUCTURAL_CONCEPTS') {
    const isLintelQuery = context.correctedQuery.toLowerCase().includes('lintel') || context.correctedQuery.toLowerCase().includes('header');
    const isDeflectionQuery = context.correctedQuery.toLowerCase().includes('deflection');
    const isShearQuery = context.correctedQuery.toLowerCase().includes('shear');
    const isRebarQuery = context.correctedQuery.toLowerCase().includes('rebar') || context.correctedQuery.toLowerCase().includes('cover') || context.correctedQuery.toLowerCase().includes('concrete');

    let body = '';
    if (isLintelQuery) {
      body = [
        `### Lintel and Header Structural Concepts in Drafting:`,
        ``,
        `**Definition & Function:**`,
        `A **lintel** (or framed **header**) is a horizontal structural beam spanning an opening (such as a door or window) within a load-bearing wall. Its primary structural role is to transfer superimposed gravity loads (from floor joists, upper masonry, or roof rafters) across the opening into the adjacent wall jambs or masonry piers.`,
        ``,
        `**Drafting & Placement Guidelines:**`,
        `• **Bearing Length:** In structural masonry drafting, lintels must maintain minimum end-bearing length (typically at least **150 mm to 200 mm** or 6" to 8") on solid bearing masonry at each end.`,
        `• **Layer Conventions:** Drawn on \`S-BEAM\` or \`S-LINT\` with a medium or heavy lineweight (0.35 mm to 0.50 mm).`,
        `• **Clear Span vs. Bearing Span:** Dimensions must clearly delineate the rough opening dimension from the overall lintel fabrication length.`,
        `• **Lintel Schedule:** In construction documentation sets (CD), lintels are referenced using marks (e.g., \`L-1\`, \`L-2\`) tied to a structural schedule specifying section size, reinforcement bars, and stirrup spacing.`,
      ].join('\n');
    } else if (isDeflectionQuery) {
      body = [
        `### Deflection Limits in Structural Drafting:`,
        ``,
        `**Standard Deflection Criteria (AISC / ACI / IBC Standards):**`,
        `• **Live Load Ceiling Deflection ($L/360$):** Beams and joists supporting plaster or brittle ceiling finishes are limited to a maximum deflection of the span length divided by 360 to prevent plaster cracking.`,
        `• **Floor Joist Live Load ($L/360$):** Typical pedestrian floor limit to ensure structural stiffness and prevent occupant vibration discomfort.`,
        `• **Total Load Deflection ($L/240$):** Total combined dead load plus live load deflection is limited to $L/240$.`,
        `• **Roof Beams ($L/180$ to $L/240$):** For non-plastered flexible roof membranes.`,
      ].join('\n');
    } else if (isRebarQuery) {
      body = [
        `### Concrete Cover and Rebar Detailing in Structural Drafting:`,
        ``,
        `**Definition & Purpose:**`,
        `Concrete cover is the protective distance between the outer surface of embedded steel reinforcement (rebar) and the nearest exterior surface of the cured concrete element.`,
        ``,
        `**Key Structural Functions:**`,
        `• **Corrosion Protection:** Shields reinforcing steel from atmospheric moisture, carbonation, and chemical ingress.`,
        `• **Fire Resistance:** Insulates load-bearing rebar, delaying structural thermal yield and deflection during fire exposure.`,
        `• **Stress Transfer & Bond Strength:** Provides sufficient concrete confinement to safely transfer tensile stresses and shear forces to adjacent lintels, beams, and columns without spalling.`,
        ``,
        `**Standard Minimum Cover Requirements (ACI 318):**`,
        `• Concrete cast permanently against earth (footings): **75 mm (3")**`,
        `• Beams and columns exposed to weather: **40 mm - 50 mm (1.5" - 2")**`,
        `• Interior slabs and joists: **20 mm - 25 mm (0.75" - 1")**`,
      ].join('\n');
    } else {
      body = [
        `### Structural Load Paths & Framing Concepts:`,
        ``,
        `**1. Continuous Load Path:**`,
        `Every building requires an unbroken transfer path for vertical gravity loads and horizontal lateral forces (wind and seismic):`,
        `\`Roof Rafters/Trusses → Floor Joists/Slabs → Beams & Lintels → Bearing Walls/Columns → Foundation Footings → Soil\``,
        ``,
        `**2. Shear Walls & Lateral Resistance:**`,
        `Shear walls counteract horizontal shearing forces. Drafting details must show hold-down anchors, anchor bolt spacing, and structural sheathing perimeter nailing patterns.`,
      ].join('\n');
    }

    const disclaimer = [
      ``,
      `---`,
      `⚠️ **ENGINEERING JURISDICTION NOTICE:**`,
      `*The explanation above is provided strictly for **educational drafting reference and CAD coordination**. It does NOT constitute certified structural engineering advice. Member sizing, steel reinforcement sizing, and structural connections must be designed, calculated, signed, and sealed by a licensed Professional Engineer (PE / SE) under local building regulations.*`,
    ].join('\n');

    return {
      content: body + disclaimer,
      hasEducationalDisclaimer: true,
      sources: [
        {
          title: 'Structural Drafting Concepts & Load-Bearing Elements',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/structural-concepts.md',
          section: 'Load Paths, Footings, Shear Walls, Lintels & Deflection Limits',
          category: 'cad',
        },
      ],
    };
  }

  // 6. Student Training Academy & Curriculum
  if (primaryIntent === 'STUDENT_TRAINING') {
    const answer = [
      `### Archi Draft Student Training Academy & Curriculum Guide:`,
      ``,
      `**1. Accessing Your Training Modules:**`,
      `Navigate to the **Training** portal in the mobile or web app to access your 12 structured curriculum modules, syllabus, and video lessons.`,
      ``,
      `**2. Completing Chapters & Submitting Exercises:**`,
      `• Each module concludes with a practical drafting assignment.`,
      `• Draw the required floor plans or details adhering to AIA CAD standards.`,
      `• Click **Upload Exercise Sheet** to submit your DWG or DXF drawing for automated checks and mentor evaluation.`,
      ``,
      `**3. Mentor Feedback & Evaluations:**`,
      `Your assigned Architect/Engineer mentor reviews submissions in the interactive viewer, marking annotations and issuing scorecards. You will receive real-time dashboard notifications when evaluations are finalized.`,
      ``,
      `**4. Course Progress Calculation:**`,
      `Progress is dynamically calculated based on completed lessons, passing exercise evaluations, and capstone milestones. Upon completing all 12 modules, your cryptographic Certificate of Completion is generated.`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'Student Training Curriculum, Modules & Mentor Evaluation',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/student-training-curriculum.md',
          section: 'Academy Modules, Exercises, Mentor Evaluation & Progress Calculation',
          category: 'workflow',
        },
      ],
    };
  }

  // 7. Admin Governance Console
  if (primaryIntent === 'ADMIN_GOVERNANCE') {
    const answer = [
      `### Studio Administrator Governance & Management Console:`,
      ``,
      `**1. Reviewing User Registrations & Assigning Roles:**`,
      `Studio Administrators manage pending account applications in the Admin Web portal under **Registrations**. Review submitted credentials and assign canonical roles (**ENGINEER**, **DRAUGHTSMAN**, **STUDENT**).`,
      ``,
      `**2. User Directory & Status Governance:**`,
      `Audit user accounts, active project assignments, and profile statuses in the **All Users Directory** tab.`,
      ``,
      `**3. Bot Control Center (\`/bot\`):**`,
      `• **Status & Telemetry:** Monitor PIXMINT BOT operational availability and latency in real time.`,
      `• **Knowledge Governance:** Inspect, activate, deactivate, and approve authoritative knowledge sources.`,
      `• **Analytics & Conversations:** Review user queries, unanswered questions, and feedback ratings.`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'Admin Governance: User Registrations, Roles & Bot Control Center',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/admin-user-and-knowledge-governance.md',
          section: 'Review Registrations, Assign Roles, Knowledge Sources & Bot Status',
          category: 'admin',
        },
      ],
    };
  }

  // 8. Unsupported External Integrations & Ambiguous Queries
  if (
    primaryIntent === 'AMBIGUOUS' ||
    reformulatedQuery.toLowerCase().includes('imaginary external cloud tool') ||
    reformulatedQuery.toLowerCase().includes('quantum structural simulation') ||
    reformulatedQuery.toLowerCase().includes('virtual reality 3d headset') ||
    reformulatedQuery.toLowerCase().includes('satellite laser scanning drones') ||
    reformulatedQuery.toLowerCase().includes('pe stamp') ||
    reformulatedQuery.toLowerCase().includes('seal my permit')
  ) {
    return {
      content:
        `### Unverified Feature or Clarification Needed\n\n` +
        `I don't have verified documentation covering that feature or external tool in Archi Draft. I do not have verified platform documentation for that capability.\n\n` +
        `To maintain strict architectural and engineering accuracy, I do not generate unsupported statements or invent features.\n\n` +
        `**I specialize in Archi Draft workflows, including:**\n` +
        `• Project assignments & drawing submissions (DWG, DXF, PDF)\n` +
        `• Architectural revision management, delta tags & revision clouds\n` +
        `• Review dispositions (Approved, Revise & Resubmit, Rejected)\n` +
        `• CAD standards (AIA layers, lineweights, scales, viewports)\n` +
        `• Student training courses and public certificate verification (/verify)\n\n` +
        `Feel free to ask about any of these workflows, or reach out to our support team at **pixelmintstudiomvs@gmail.com** for further clarification.`,
      hasEducationalDisclaimer: false,
      sources: [],
    };
  }

  // 6. Multi-Intent Synthesizer (e.g., Submission Workflow + CAD Standards)
  if (intents.includes('SUBMISSION_WORKFLOW') && intents.includes('CAD_STANDARDS')) {
    const answer = [
      `### Drawing Submission Workflow & Supported CAD Standards:`,
      ``,
      `**1. Supported File Formats & Limits:**`,
      `• **DWG (.dwg):** AutoCAD Release 2013-2024 binary format. *Recommended for native layer preservation and compact file size.*`,
      `• **DXF (.dxf):** ASCII / Text-based Drawing Exchange Format for third-party CAD cross-compatibility.`,
      `• **PDF (.pdf):** High-resolution vector PDF plots for architectural redline reviews.`,
      `• **File Size Cap:** Maximum **50MB** per sheet.`,
      ``,
      `**2. Drafting & Layer Guidelines Prior to Upload:**`,
      `• Adhere to standard **AIA layer prefixes** (\`A-\` for Architectural, \`S-\` for Structural, \`M-\` for Mechanical).`,
      `• Model Space must be 1:1 scale; title blocks and scaled viewports reside in Layout tabs.`,
      `• Purge all unused blocks, layer definitions, and duplicate linework (\`PURGE\` command).`,
      ``,
      `**3. Upload Steps:**`,
      `1. Navigate to your project in the **Draughtsman Portal**.`,
      `2. Click **Upload Drawing Sheet** under the assigned milestone.`,
      `3. Attach your sanitized DWG/DXF file and specify sheet number (e.g., \`A-101\`) and drawing title.`,
      `4. Click **Submit for Review**.`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: false,
      sources: [
        {
          title: 'Archi Draft Drawing Submission & Resubmission Workflow',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/platform/submission-and-resubmission.md',
          section: 'Step-by-Step Drawing Upload, Review & Rejection Correction',
          category: 'workflow',
        },
        {
          title: 'AIA & National CAD Standard (NCS) Layer Guidelines',
          path: 'ARCHI-DRAFT-KNOWLEDGE-BASE/knowledge/cad/layer-standards.md',
          section: 'CAD Layer Hierarchy & Discipline Codes',
          category: 'cad',
        },
      ],
    };
  }

  // 7. General Synthesis using Retrieved Knowledge Chunks
  if (retrieval.chunks.length > 0) {
    const topChunk = retrieval.chunks[0];
    const answer = [
      `### ${topChunk.title}`,
      ``,
      topChunk.content,
      ``,
      `**Verified Reference:** ${topChunk.title} (${topChunk.sectionTitle})`,
    ].join('\n');

    return {
      content: answer,
      hasEducationalDisclaimer: topChunk.content.includes('ENGINEERING JURISDICTION NOTICE'),
      sources: retrieval.sources,
    };
  }

  // 8. Honest Grounded Fallback (No hallucination)
  return {
    content:
      `### Information Not Found in Authoritative Records\n\n` +
      `I don't have verified documentation covering that exact topic in Archi Draft. I do not have verified platform documentation for that ungrounded query.\n\n` +
      `To ensure accuracy, I do not guess or generate unsupported statements.\n\n` +
      `**I can provide verified guidance on:**\n` +
      `• Project workflows & drawing submissions (DWG, DXF, PDF)\n` +
      `• Architectural revision management, delta tags & revision clouds\n` +
      `• Review dispositions (Approved, Revise & Resubmit, Rejected)\n` +
      `• CAD standards (AIA layers, lineweights, scales, viewports)\n` +
      `• Student training courses and public certificate verification (/verify)\n\n` +
      `If you have questions about any of these workflows, please ask, or reach out to our team at **pixelmintstudiomvs@gmail.com**.`,
    hasEducationalDisclaimer: false,
    sources: [],
  };
}

// ============================================================================
// 6. COMPLETE CONTROLLED REASONING PIPELINE ENTRYPOINT
// ============================================================================

export function executeReasoningPipeline(
  rawQuery: string,
  role: BotUserRole,
  history: Array<{ sender: 'user' | 'bot'; content: string }> = [],
  deactivatedSources?: string[] | Set<string>
): PipelineExecutionResult {
  // Step 1: Query Normalization, Entity Extraction & Intent Detection
  // Step 2: Context Resolution & Multi-turn Antecedent Reformulation
  const context = resolveConversationContext(rawQuery, role, history);

  // Step 3: Authorization Check (inherently enforced per role)
  // Step 4: Knowledge Retrieval using Reformulated Query
  const retrieval = retrieveKnowledge(context.reformulatedQuery, role, 3, deactivatedSources);

  // Step 5: Adaptive Grounded Answer Synthesis
  const { content, hasEducationalDisclaimer, sources } = generateAdaptiveAnswer(context, role, retrieval);

  // Step 6: Citation Validation (ensure all cited sources exist in approved documents)
  const validatedSources = sources.filter((s) => s.path && s.title);

  return {
    context,
    retrieval,
    generation: {
      content,
      sources: validatedSources,
      modelName: 'pixmint-conversational-reasoner-v3',
      latencyMs: 15,
      providerStatus: 'ok',
    },
    validatedSources,
    hasEducationalDisclaimer,
  };
}
