-- Add lifecycle timestamps for stocktake orders.
ALTER TABLE stocktake_order
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
