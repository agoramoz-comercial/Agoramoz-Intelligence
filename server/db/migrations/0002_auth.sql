-- AGZ-S1: password credentials (scrypt). NULL = no local password (e.g. future OIDC-only user).
ALTER TABLE users ADD COLUMN password_hash text;
ALTER TABLE users ADD COLUMN password_updated_at timestamptz;
