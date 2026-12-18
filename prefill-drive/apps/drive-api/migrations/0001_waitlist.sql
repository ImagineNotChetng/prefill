-- Waitlist signups. Only what is needed to send a launch email:
-- no IP addresses, no user agents, no tracking ids.
CREATE TABLE waitlist (
    id          UUID PRIMARY KEY,
    email       TEXT NOT NULL,
    product     TEXT NOT NULL DEFAULT 'notes',
    plan        TEXT NOT NULL DEFAULT 'undecided'
                CHECK (plan IN ('self-host', 'hosted', 'undecided')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT waitlist_email_product_key UNIQUE (email, product)
);
