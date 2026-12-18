-- Large files live in object storage (Cloudflare R2), not in Postgres.
--
-- The browser encrypts a file and uploads the ciphertext straight to the bucket; the
-- server only hands out short-lived signed URLs and keeps this ledger so storage is
-- counted against the plan. The file's name, type and which note uses it stay inside
-- an ordinary encrypted record. A blob's id is that record's id.
CREATE TABLE blobs (
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    id         UUID NOT NULL,
    -- Bytes of ciphertext. Counted in users.storage_used_bytes from the moment it is reserved.
    size       BIGINT NOT NULL CHECK (size > 0),
    -- False until the upload is confirmed; unconfirmed rows are cleaned up after an hour.
    committed  BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id)
);
CREATE INDEX blobs_pending_idx ON blobs (created_at) WHERE NOT committed;
