-- Billing. The payment provider (Stripe) owns the money; this only remembers who a user is
-- there, which subscription is theirs, and what it currently grants.
--
-- `plan_id` stays the single source of truth for limits: the webhook moves a user between
-- plans, and everything else (storage checks, the footer) keeps reading `plan_id` as before.
ALTER TABLE users
    ADD COLUMN stripe_customer_id     TEXT UNIQUE,
    ADD COLUMN stripe_subscription_id TEXT,
    ADD COLUMN plan_interval          TEXT CHECK (plan_interval IN ('month', 'year')),
    ADD COLUMN billing_status         TEXT,
    ADD COLUMN plan_renews_at         TIMESTAMPTZ,
    ADD COLUMN plan_cancels           BOOLEAN NOT NULL DEFAULT false,
    -- Provider events can arrive out of order; an event older than this is ignored.
    ADD COLUMN billing_event_at       BIGINT NOT NULL DEFAULT 0;
