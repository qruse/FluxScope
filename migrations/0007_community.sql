-- Community board (/community/): guest posts with a nickname and a delete password, like guest comments.
-- The Worker also creates this on first request (ensureSchema in worker/index.js).
CREATE TABLE IF NOT EXISTS community_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'web',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS community_ip ON community_posts(ip_hash, created_at);
