-- ===================================================================
-- LearnHub v3 - Full Production Schema
-- ===================================================================

-- USERS
CREATE TABLE IF NOT EXISTS users (
  id              TEXT PRIMARY KEY,
  username        TEXT UNIQUE NOT NULL,
  email           TEXT UNIQUE,
  phone           TEXT,
  password_hash   TEXT NOT NULL,
  display_name    TEXT,
  photo_url       TEXT,
  role            TEXT NOT NULL DEFAULT 'user',          -- 'admin' | 'user'
  auth_provider   TEXT NOT NULL DEFAULT 'local',         -- 'local'|'google'|'github'|'phone'
  provider_uid    TEXT,
  is_active       INTEGER NOT NULL DEFAULT 1,
  is_chat_blocked INTEGER NOT NULL DEFAULT 0,
  bio             TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  last_login      TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- ADMIN SECURITY QUESTIONS (extra layer beyond password)
CREATE TABLE IF NOT EXISTS admin_security (
  user_id         TEXT PRIMARY KEY,
  q_father        TEXT,
  q_mother        TEXT,
  q_dob           TEXT,
  q_state         TEXT,
  q_village       TEXT,
  q_pet           TEXT,
  q_school        TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- SESSIONS (JWT-less simple token table)
CREATE TABLE IF NOT EXISTS sessions (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- APP SETTINGS (single row, key/value JSON store)
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- STORAGE BACKENDS (multiple Firebase/GitHub/R2/Custom configs the admin can register)
CREATE TABLE IF NOT EXISTS storage_backends (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL,            -- 'firebase'|'github'|'r2'|'d1'|'custom'
  config        TEXT NOT NULL,            -- JSON
  is_active     INTEGER NOT NULL DEFAULT 1,
  is_default    INTEGER NOT NULL DEFAULT 0,
  allowed_types TEXT NOT NULL DEFAULT '["video","pdf","audio","image","text"]',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- CONTENT (videos / pdfs / images / audio / text uploaded by admin or users)
CREATE TABLE IF NOT EXISTS content (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  type        TEXT NOT NULL,              -- 'video'|'pdf'|'audio'|'image'|'text'
  url         TEXT NOT NULL,              -- public URL on chosen backend
  size_bytes  INTEGER NOT NULL DEFAULT 0,
  backend_id  TEXT NOT NULL,
  group_id    TEXT,                       -- optional: attached to a group
  is_public   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (owner_id) REFERENCES users(id),
  FOREIGN KEY (backend_id) REFERENCES storage_backends(id)
);
CREATE INDEX IF NOT EXISTS idx_content_owner ON content(owner_id);
CREATE INDEX IF NOT EXISTS idx_content_group ON content(group_id);

-- GROUPS
CREATE TABLE IF NOT EXISTS groups (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  description     TEXT,
  is_public       INTEGER NOT NULL DEFAULT 1,
  password_hash   TEXT,                          -- nullable; required if private+password
  owner_id        TEXT NOT NULL,
  ai_enabled      INTEGER NOT NULL DEFAULT 0,    -- group creator allows AI in chat
  chat_locked     INTEGER NOT NULL DEFAULT 0,    -- admin can lock chatting
  chat_hidden     INTEGER NOT NULL DEFAULT 0,    -- admin can hide chat tab
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (owner_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'member',     -- 'owner'|'admin'|'member'
  joined_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id),
  FOREIGN KEY (group_id) REFERENCES groups(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- MESSAGES (group chat)
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,                 -- 'ai' for AI messages
  username    TEXT NOT NULL,
  content     TEXT NOT NULL,
  is_ai       INTEGER NOT NULL DEFAULT 0,
  attachment_id TEXT,                        -- optional content.id
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (group_id) REFERENCES groups(id)
);
CREATE INDEX IF NOT EXISTS idx_messages_group ON messages(group_id, created_at);

-- AI BRAIN: stores concept embeddings the AI learns over time.
-- We don't store full sentences -- we store concept tokens, frequencies, and links.
CREATE TABLE IF NOT EXISTS ai_concepts (
  token       TEXT PRIMARY KEY,           -- normalized concept/lemma
  freq        INTEGER NOT NULL DEFAULT 1,
  meaning     TEXT,                       -- cached dictionary meaning
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_associations (
  token_a    TEXT NOT NULL,
  token_b    TEXT NOT NULL,
  weight     REAL NOT NULL DEFAULT 1.0,
  PRIMARY KEY (token_a, token_b)
);

CREATE TABLE IF NOT EXISTS ai_facts (
  id         TEXT PRIMARY KEY,
  topic      TEXT NOT NULL,
  fact       TEXT NOT NULL,
  source     TEXT,                        -- 'wikipedia'|'wiktionary'|'duckduckgo'|'chat'
  confidence REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_facts_topic ON ai_facts(topic);

-- ADMIN LOGS
CREATE TABLE IF NOT EXISTS admin_logs (
  id          TEXT PRIMARY KEY,
  action      TEXT NOT NULL,
  details     TEXT,
  performed_by TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
