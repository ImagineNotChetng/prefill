-- The payment provider is Polar, not Stripe. The columns only ever held opaque provider ids,
-- so rename them rather than carry a vendor name through the schema. Event ordering now uses
-- the provider's event time in milliseconds (the column is already a BIGINT).
ALTER TABLE users RENAME COLUMN stripe_customer_id TO billing_customer_id;
ALTER TABLE users RENAME COLUMN stripe_subscription_id TO billing_subscription_id;
UPDATE users SET billing_event_at = 0;
