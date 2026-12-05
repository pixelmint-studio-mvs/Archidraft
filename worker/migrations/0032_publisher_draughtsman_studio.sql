-- Standardize publisher identity to DRAUGHTSMAN STUDIO across business profile and legal documents.
UPDATE legal_business_profile
SET
  legal_proprietor = 'DRAUGHTSMAN STUDIO',
  operating_brand = 'DRAUGHTSMAN STUDIO',
  grievance_officer_name = 'DRAUGHTSMAN STUDIO',
  grievance_officer_designation = 'Grievance Redressal Desk — Draughtsman Studio',
  updated_at = CURRENT_TIMESTAMP
WHERE id = 'current';

UPDATE legal_documents
SET
  content = REPLACE(
    REPLACE(
      REPLACE(content, ' (MOHAMMED MOSIN S)', ''),
      ', a sole proprietorship operated by MOHAMMED MOSIN S',
      ''
    ),
    'MOHAMMED MOSIN S',
    'DRAUGHTSMAN STUDIO'
  ),
  change_summary = REPLACE(COALESCE(change_summary, ''), 'MOHAMMED MOSIN S', 'DRAUGHTSMAN STUDIO'),
  updated_at = CURRENT_TIMESTAMP
WHERE INSTR(UPPER(content), 'MOSIN') > 0 OR INSTR(UPPER(COALESCE(change_summary, '')), 'MOSIN') > 0;
