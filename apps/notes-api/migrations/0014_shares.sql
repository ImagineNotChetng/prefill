-- View-only share links for Drive, Docs and Sheets.
--
-- The server stores ciphertext only. The share key is either carried in the link fragment
-- (public link) or sealed to a recipient's public key (account grant). owner_key is the
-- share key wrapped with the owner's account key so the owner can update the snapshot or
-- add people later without rotating the link.
CREATE TABLE shares (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token       TEXT NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 16 AND 96),
    owner_id    UUID NOT NULL,
    item_id     UUID NOT NULL,
    public      BOOLEAN NOT NULL DEFAULT false,
    owner_key   TEXT NOT NULL,
    ciphertext  BYTEA NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_id, item_id)
);
CREATE INDEX shares_owner_id_idx ON shares (owner_id);

CREATE TABLE share_grants (
    share_id    UUID NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    user_id     UUID NOT NULL,
    email       TEXT NOT NULL,
    wrapped_key TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (share_id, user_id)
);
CREATE INDEX share_grants_user_id_idx ON share_grants (user_id);
