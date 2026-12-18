-- Account recovery with the recovery key.
--
-- The recovery key is 256 random bits shown once at signup. The browser derives
-- a *recovery auth key* from it (a separate subkey from the one that wraps the
-- account key) and sends that as proof of possession; we store only an Argon2id
-- hash of it, like the login auth key. The recovery key itself never reaches us.
--
-- NULL for accounts created before this existed. They can make a new recovery
-- key from the Security page while signed in.
ALTER TABLE users
    ADD COLUMN recovery_auth_salt BYTEA,
    ADD COLUMN recovery_auth_hash BYTEA;
