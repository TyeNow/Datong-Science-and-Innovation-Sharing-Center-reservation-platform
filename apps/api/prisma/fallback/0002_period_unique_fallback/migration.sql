-- architecture §7.2 fallback. Applied only when btree_gist probe fails.
-- Default deploy MUST NOT apply this file. Probe script copies it when needed.

CREATE TABLE IF NOT EXISTS reservation_period_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES reservations(id),
  group_id UUID,
  lab_id UUID NOT NULL REFERENCES labs(id),
  date DATE NOT NULL,
  period_id UUID NOT NULL REFERENCES periods(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS reservation_period_slots_unique_active
  ON reservation_period_slots (lab_id, date, period_id);
