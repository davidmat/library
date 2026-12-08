-- Migration 0011: sign-in hand-off to the MCP Worker (decision 179). The MCP Worker runs on its own
-- host, so it cannot read the Library session cookie. When an assistant asks to connect, the API
-- checks the session on its own host and issues a one-time ticket for that one authorisation
-- request; the MCP Worker redeems it over its Service Binding to show and accept the consent page.
CREATE TABLE assistant_sign_ins (
  ticket_hash TEXT PRIMARY KEY,         -- SHA-256 of the ticket; the ticket itself is never stored
  user_id TEXT NOT NULL REFERENCES users(id),
  request_hash TEXT NOT NULL,           -- SHA-256 of the authorisation request's URL it was issued for
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX assistant_sign_ins_expires ON assistant_sign_ins(expires_at);
