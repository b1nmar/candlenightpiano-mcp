-- D1 schema for booking requests.
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,              -- pending_payment | confirmed | expired | cancelled | failed
  service TEXT NOT NULL,
  hours REAL,
  zone TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  venue_name TEXT,
  venue_address TEXT,
  client_name TEXT,
  client_email TEXT,
  client_phone TEXT,
  organization TEXT,
  event_type TEXT,
  notes TEXT,
  quote_json TEXT NOT NULL,
  deposit INTEGER NOT NULL,
  sumup_checkout_id TEXT,
  payment_url TEXT,
  calendar_event_ids TEXT,
  expires_at INTEGER NOT NULL,
  paid_at INTEGER,
  cancelled_at INTEGER,
  last_end INTEGER NOT NULL,
  fake_paid INTEGER NOT NULL DEFAULT 0,
  channel TEXT NOT NULL DEFAULT 'claude',  -- claude | chatgpt | web
  lang TEXT                                -- language of the web form
);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_email ON bookings(client_email);
CREATE INDEX IF NOT EXISTS idx_bookings_checkout ON bookings(sumup_checkout_id);

CREATE TABLE IF NOT EXISTS booking_sessions (
  booking_id TEXT NOT NULL,
  date TEXT NOT NULL,                -- local YYYY-MM-DD (Europe/Madrid)
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  PRIMARY KEY (booking_id, start_ms)
);
CREATE INDEX IF NOT EXISTS idx_sessions_date ON booking_sessions(date);

-- 15-minute holds while a visitor fills in the web booking form (one row per session). They expire by comparing expires_at.
CREATE TABLE IF NOT EXISTS holds (
  token TEXT NOT NULL,
  visitor TEXT NOT NULL,             -- short hash of the visitor's network, only to cap holds per visitor
  expires_at INTEGER NOT NULL,
  date TEXT NOT NULL,                -- local YYYY-MM-DD (Europe/Madrid)
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  PRIMARY KEY (token, start_ms)
);
CREATE INDEX IF NOT EXISTS idx_holds_date ON holds(date);
