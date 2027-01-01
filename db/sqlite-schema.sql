PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS local_demo_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  first_name TEXT,
  middle_name TEXT,
  last_name TEXT,
  email TEXT NOT NULL UNIQUE,
  email_normalized TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'Employee',
  dept TEXT,
  head_of_dept TEXT,
  title TEXT,
  employment_type TEXT NOT NULL DEFAULT 'Contract of Service',
  requested_role TEXT,
  requested_dept TEXT,
  requested_employment_type TEXT,
  salary TEXT,
  salary_history TEXT NOT NULL DEFAULT '[]',
  leave_credits TEXT,
  avatar TEXT,
  signature TEXT,
  password_hash TEXT NOT NULL,
  security_pin_hash TEXT,
  privacy_notice_accepted_at TEXT,
  security_pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
  security_pin_locked_until TEXT,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  sub_type TEXT,
  section TEXT,
  applicant_id TEXT NOT NULL,
  applicant_name TEXT,
  date_filed TEXT,
  log_date TEXT,
  time_in TEXT,
  time_out TEXT,
  start_date TEXT,
  end_date TEXT,
  total_days INTEGER,
  leave_details TEXT,
  extra_off_date TEXT,
  reason TEXT,
  attachment_name TEXT,
  attachment_id TEXT,
  status TEXT NOT NULL,
  dept_head_approval TEXT,
  hr_approval TEXT,
  final_approval TEXT,
  approved_by TEXT,
  approval_date TEXT,
  tagged_users TEXT NOT NULL DEFAULT '[]',
  logs TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  date TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS archives (
  id TEXT PRIMARY KEY,
  original_req_id TEXT NOT NULL,
  applicant_id TEXT NOT NULL,
  recipient_id TEXT,
  applicant_name TEXT,
  type TEXT,
  section TEXT,
  status TEXT,
  archived_date TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  request_id TEXT,
  uploaded_by TEXT,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  blob_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS profile_media (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  blob_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS position_titles (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  title_normalized TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS space_invaders_scores (
  user_id TEXT PRIMARY KEY,
  high_score INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pin_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public_chat_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_avatar TEXT,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public_chat_presence (
  user_id TEXT PRIMARY KEY,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS suggestions (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'New',
  resolution_note TEXT,
  reviewed_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS requests_applicant_idx ON requests (applicant_id);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id);
CREATE INDEX IF NOT EXISTS attachments_request_idx ON attachments (request_id);
CREATE INDEX IF NOT EXISTS profile_media_user_idx ON profile_media (user_id);
CREATE INDEX IF NOT EXISTS profile_media_user_type_idx ON profile_media (user_id, media_type);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS public_chat_messages_created_idx ON public_chat_messages (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS public_chat_presence_last_seen_idx ON public_chat_presence (last_seen_at DESC);
CREATE INDEX IF NOT EXISTS suggestions_created_idx ON suggestions (created_at DESC);
