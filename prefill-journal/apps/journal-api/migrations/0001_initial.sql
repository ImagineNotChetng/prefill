-- prefill Journal: encrypted records and the ledger of files in object storage.
--
-- Sign-in, keys, sessions, plans, billing and storage usage belong to the shared prefill
-- account service (prefill-accounts), one account for every prefill app. Journal keeps
-- only its own data here, keyed by the person's id from that service. Zero-knowledge
-- throughout: everything stored below is ciphertext the server can't open.

-- ── Members ─────────────────────────────────────────────────────────────
-- One row per person who has used Journal. Writes lock it, so one person's writes are
-- counted against their storage one at a time.
CREATE TABLE members (
    user_id     UUID PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Encrypted records ───────────────────────────────────────────────────
-- Everything a person writes is a record: a journal, a day's page, a photo. What a
-- record *is* lives inside the ciphertext, so the server sees neither content nor
-- structure (not even which journal a page belongs to, or its date).
CREATE SEQUENCE record_seq;

CREATE TABLE records (
    user_id     UUID NOT NULL,
    -- Chosen by the browser. Scoped to the user.
    id          UUID NOT NULL,
    -- Starts at 1, +1 on every write. A write names the version it started from.
    version     INTEGER NOT NULL CHECK (version >= 1),
    -- Position in the user's change feed. Devices ask for "everything after seq N".
    seq         BIGINT NOT NULL,
    ciphertext  BYTEA NOT NULL,
    -- A delete keeps the row (so other devices hear about it) but drops the bytes.
    deleted     BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id)
);
CREATE INDEX records_user_seq_idx ON records (user_id, seq);

-- ── Large files in object storage ───────────────────────────────────────
-- The browser encrypts a photo and uploads the ciphertext straight to the bucket; the
-- server hands out short-lived signed URLs and keeps this ledger so storage is counted.
CREATE TABLE blobs (
    user_id    UUID NOT NULL,
    id         UUID NOT NULL,
    size       BIGINT NOT NULL CHECK (size > 0),
    -- False until the upload is confirmed; unconfirmed rows are cleaned up after an hour.
    committed  BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id)
);
CREATE INDEX blobs_pending_idx ON blobs (created_at) WHERE NOT committed;
