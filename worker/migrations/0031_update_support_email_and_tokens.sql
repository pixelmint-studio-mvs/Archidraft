-- Replace personal grievance email with official support desk and backfill missing module verification tokens.
UPDATE legal_business_profile
SET
  support_email = 'support@draughtsmanstudio.com',
  privacy_email = 'support@draughtsmanstudio.com',
  grievance_email = 'support@draughtsmanstudio.com',
  physical_address_status = 'CLAIMED',
  physical_address_line1 = COALESCE(physical_address_line1, 'Official Studio Support Desk, Republic of India'),
  grievance_officer_name = 'MOHAMMED MOSIN S',
  grievance_officer_designation = 'Sole Proprietor & Grievance Officer',
  grievance_officer_appointment_status = 'CLAIMED',
  grievance_officer_appointment_date = COALESCE(grievance_officer_appointment_date, '2026-10-24'),
  updated_at = CURRENT_TIMESTAMP
WHERE id = 'current';

UPDATE legal_documents
SET
  content = REPLACE(content, 'mosin@draughtsmanstudio.com', 'support@draughtsmanstudio.com')
WHERE INSTR(content, 'mosin@draughtsmanstudio.com') > 0;

UPDATE student_credentials
SET verification_token = lower(hex(randomblob(16)))
WHERE verification_token IS NULL OR TRIM(verification_token) = '';
