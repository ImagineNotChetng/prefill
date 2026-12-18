-- Paid plans. Every plan has every feature; plans differ only in storage.
--
-- Why these numbers: object storage costs about $0.015 per GB-month with no
-- egress fee, so even a full 100 GB account costs ~$1.50 a month to hold, and a
-- full 10 GB one ~$0.15. The payment processor takes roughly 4% + $0.40 per
-- charge, which is why yearly (ten months' price) is the better deal for both
-- sides. Prices are in US cents; the free plan costs nothing.
ALTER TABLE plans
    ADD COLUMN price_monthly_cents INTEGER NOT NULL DEFAULT 0 CHECK (price_monthly_cents >= 0),
    ADD COLUMN price_yearly_cents  INTEGER NOT NULL DEFAULT 0 CHECK (price_yearly_cents >= 0);

INSERT INTO plans (id, name, storage_limit_bytes, price_monthly_cents, price_yearly_cents) VALUES
    ('plus', 'Plus',  10737418240,  300,  3000),   --  10 GB
    ('pro',  'Pro',  107374182400,  800,  8000);   -- 100 GB
