-- Accounts, sessions, plans and billing move to the shared prefill account service, which every
-- prefill app uses. Notes keeps its own data here, keyed by the person's id from that service.
--
-- Notes had no users yet when this moved, so nothing is carried over. The old tables are
-- renamed rather than dropped, so nothing is lost if that turns out to be wrong; a later
-- migration can drop them.

-- One row per person who has used Notes, to queue their writes one at a time.
CREATE TABLE members (
    user_id     UUID PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO members (user_id)
    SELECT user_id FROM records UNION SELECT user_id FROM blobs
    ON CONFLICT DO NOTHING;

ALTER TABLE records DROP CONSTRAINT IF EXISTS records_user_id_fkey;
ALTER TABLE blobs DROP CONSTRAINT IF EXISTS blobs_user_id_fkey;

ALTER TABLE email_changes RENAME TO legacy_email_changes;
ALTER TABLE email_verifications RENAME TO legacy_email_verifications;
ALTER TABLE sessions RENAME TO legacy_sessions;
ALTER TABLE users RENAME TO legacy_users;
ALTER TABLE plans RENAME TO legacy_plans;
