-- Accounts, sessions and plans.
--
-- Zero-knowledge: the browser derives two keys from the password with Argon2id.
-- The server only ever receives the *auth key* (and hashes it again); the
-- *encryption key* never leaves the browser. Everything below that looks like a
-- key is either public or ciphertext the server can't open.

CREATE TABLE plans (
    id                   TEXT PRIMARY KEY,
    name                 TEXT NOT NULL,
    -- Total ciphertext a user on this plan may store.
    storage_limit_bytes  BIGINT NOT NULL CHECK (storage_limit_bytes > 0)
);

-- Free tier: every feature, 100 MB of storage. Paid plans (more storage) are
-- added here when billing lands.
INSERT INTO plans (id, name, storage_limit_bytes) VALUES ('free', 'Free', 104857600);

CREATE TABLE users (
    id                            UUID PRIMARY KEY,
    email                         TEXT NOT NULL,
    plan_id                       TEXT NOT NULL DEFAULT 'free' REFERENCES plans (id),
    storage_used_bytes            BIGINT NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0),

    -- Login: Argon2id hash of the client-derived auth key (server-side salt).
    auth_salt                     BYTEA NOT NULL,
    auth_hash                     BYTEA NOT NULL,

    -- How the browser turns the password into keys. Public, returned before login.
    kdf_salt                      BYTEA NOT NULL,
    kdf_opslimit                  INTEGER NOT NULL CHECK (kdf_opslimit BETWEEN 2 AND 10),
    kdf_memlimit_kib              INTEGER NOT NULL CHECK (kdf_memlimit_kib BETWEEN 32768 AND 524288),

    -- Key bundle. The account key is random and encrypts everything else; it is
    -- stored wrapped by the password key and, separately, by the recovery key.
    wrapped_account_key           BYTEA NOT NULL,
    recovery_wrapped_account_key  BYTEA NOT NULL,
    -- User keypair, generated now so sharing can be added later without a key
    -- migration. The private half is encrypted with the account key.
    public_key                    BYTEA NOT NULL,
    wrapped_private_key           BYTEA NOT NULL,

    created_at                    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_email_key UNIQUE (email)
);

CREATE TABLE sessions (
    -- SHA-256 of the cookie value, so a database leak doesn't leak sessions.
    token_hash  BYTEA PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
