-- Seed default settings. Admin is created on first run via API (so password hash uses runtime crypto).

INSERT OR IGNORE INTO settings(key, value) VALUES
  ('app',          '{"appName":"LearnHub","appLogo":"","primaryColor":"#6366f1","darkMode":true}'),
  ('login',        '{"username_password":true,"google":false,"github":false,"phone":false,"email_password":false}'),
  ('ai',           '{"enabled":true,"canLearn":true,"responseStyle":"friendly","character":"JARVIS","searchWeb":true,"useWiktionary":true,"useWikipedia":true,"useDuckDuckGo":true}'),
  ('chat',         '{"enabled":true,"allowAIInGroups":true,"profanityFilter":true}'),
  ('storage',      '{"defaultBackendId":"local"}');

-- Built-in local backend (uses our own /api/files endpoint)
INSERT OR IGNORE INTO storage_backends(id, name, kind, config, is_active, is_default, allowed_types) VALUES
  ('local', 'Built-in Storage (D1/R2)', 'r2', '{"bucket":"webapp-bucket"}', 1, 1, '["video","pdf","audio","image","text"]');
