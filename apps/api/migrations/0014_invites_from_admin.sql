-- Invites made on the admin page (decision 241): who made one, and when an admin withdrew it.
ALTER TABLE invites ADD COLUMN created_by TEXT;
ALTER TABLE invites ADD COLUMN revoked_at INTEGER;
