-- Possessed accounts (optional "Sign in with Google"). D1 binding SPIRIT_DB, database "possessed".
-- Apply:  cd worker && npx wrangler d1 migrations apply possessed --local    (add --remote for the deployed database)
-- Only what sign-in needs: no password, no Google tokens, no creatures (they stay in the browser).

CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY,
  google_sub   TEXT    NOT NULL UNIQUE,   -- Google's stable account id ("sub")
  name         TEXT,
  email        TEXT,
  avatar_url   TEXT,
  created_at   INTEGER NOT NULL,          -- ms since epoch
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,          -- hex SHA-256 of the cookie token; the token itself is never stored
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL             -- rolling, 30 days
);

CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);
