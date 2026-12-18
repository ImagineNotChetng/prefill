-- Encrypted records: the one table every product stores its data in.
--
-- The server can't read a record. It sees an id, a version, a size and an opaque
-- blob; what the record *is* (a notebook, a page, its title, which notebook it
-- belongs to) is inside the ciphertext. That keeps the structure of someone's
-- notes private too, and means every product can share this table.
CREATE SEQUENCE record_seq;

CREATE TABLE records (
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Chosen by the browser, so creating a record works offline-optimistically.
    -- Scoped to the user: two users picking the same id never touch each other.
    id          UUID NOT NULL,
    -- Starts at 1, +1 on every write. A write must say which version it started
    -- from, so two devices editing the same page can't silently overwrite each other.
    version     INTEGER NOT NULL CHECK (version >= 1),
    -- Position in the user's change feed. Devices ask for "everything after seq N".
    seq         BIGINT NOT NULL,
    ciphertext  BYTEA NOT NULL,
    -- A delete keeps the row (so other devices hear about it) but drops the
    -- ciphertext, so the storage is freed straight away.
    deleted     BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id)
);
CREATE INDEX records_user_seq_idx ON records (user_id, seq);
