-- Signed-in devices, and changing the email address.
--
-- A session gets a public id (the cookie token stays secret and only its hash is stored), a
-- plain label such as "Chrome on macOS" taken from the User-Agent, and when it was last used.
-- No IP address is kept.
ALTER TABLE sessions
    ADD COLUMN id           UUID NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN device       TEXT NOT NULL DEFAULT 'Unknown device',
    ADD COLUMN last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE UNIQUE INDEX sessions_id_idx ON sessions (id);

-- A requested change of address, waiting for the link sent to the NEW address to be opened.
-- One pending change per user; a newer request replaces it.
CREATE TABLE email_changes (
    user_id     UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    new_email   TEXT NOT NULL,
    -- SHA-256 of the token in the emailed link
    token_hash  BYTEA NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL
);
