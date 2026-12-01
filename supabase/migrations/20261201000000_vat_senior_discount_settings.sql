-- Adds VAT rate and senior-citizen/PWD discount rate as configurable Settings,
-- so admin can edit them (Admin → Settings) instead of them being hardcoded
-- or, as before, not existing at all (the "incl. taxes" label on medicine
-- cards was static text with no real rate behind it).
ALTER TABLE public."Settings"
  ADD COLUMN IF NOT EXISTS vat_rate_percent numeric(5,2) NOT NULL DEFAULT 12.00
    CHECK (vat_rate_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS senior_discount_percent numeric(5,2) NOT NULL DEFAULT 20.00
    CHECK (senior_discount_percent BETWEEN 0 AND 100);

NOTIFY pgrst, 'reload schema';
