-- Email verification.
--
-- A new account starts unverified and can't store anything until the address is
-- confirmed. Unverified accounts are deleted after a week (see main.rs), so a
-- typo or a squatted address doesn't hold an email forever.
ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ;

CREATE TABLE email_verifications (
    -- SHA-256 of the token in the emailed link, so a database leak doesn't leak links.
    token_hash  BYTEA PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX email_verifications_user_id_idx ON email_verifications (user_id);
CREATE INDEX email_verifications_expires_at_idx ON email_verifications (expires_at);
