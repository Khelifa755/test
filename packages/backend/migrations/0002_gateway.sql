-- AI Gateway tables
-- Applied by the existing migration runner in src/lib/migrate.ts

-- ── subscriptions ────────────────────────────────────────────────────────────
-- Authoritative tier record. One row per user. The gateway reads from here,
-- not from users.tier (which is kept for heartbeat backward compat).
CREATE TABLE IF NOT EXISTS subscriptions (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier                 TEXT        NOT NULL DEFAULT 'free'
                                   CHECK (tier IN ('free', '40dt', '80dt')),
  status               TEXT        NOT NULL DEFAULT 'active'
                                   CHECK (status IN ('active', 'suspended')),
  token_budget_monthly BIGINT      NOT NULL DEFAULT 50000,  -- monthly token cap
  started_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  renewed_at           TIMESTAMPTZ,
  UNIQUE (user_id)
);

-- Migrate existing paid users → 40dt, everyone else → free.
INSERT INTO subscriptions (user_id, tier, status, token_budget_monthly)
SELECT
  id,
  CASE WHEN tier = 'paid' THEN '40dt' ELSE 'free' END,
  'active',
  CASE WHEN tier = 'paid' THEN 4000000 ELSE 50000 END
FROM users
ON CONFLICT (user_id) DO NOTHING;

-- ── ai_requests ───────────────────────────────────────────────────────────────
-- Immutable ledger. One row per attempt, including rejected and failed ones.
-- NEVER update rows — insert only.
CREATE TABLE IF NOT EXISTS ai_requests (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id      TEXT,
  ip             TEXT,
  model          TEXT        NOT NULL,
  prompt_hash    TEXT,                          -- SHA-256 of normalized input
  input_tokens   INTEGER     NOT NULL DEFAULT 0,
  output_tokens  INTEGER     NOT NULL DEFAULT 0,
  cached_tokens  INTEGER     NOT NULL DEFAULT 0,
  cost_usd       NUMERIC(12,8) NOT NULL DEFAULT 0,
  latency_ms     INTEGER,
  status         TEXT        NOT NULL
                             CHECK (status IN ('success', 'failure', 'rejected')),
  reject_reason  TEXT,       -- null on success; e.g. 'quota_exceeded', 'rate_limit',
                             -- 'token_cap', 'flagged_duplicate', 'openrouter_error'
  from_cache     BOOLEAN     NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_requests_user_id_idx    ON ai_requests (user_id);
CREATE INDEX IF NOT EXISTS ai_requests_created_at_idx ON ai_requests (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_requests_prompt_hash_idx ON ai_requests (prompt_hash, created_at DESC);

-- ── monthly_usage ─────────────────────────────────────────────────────────────
-- Rolling aggregate per user per calendar month.
-- Updated (upserted) after every request attempt.
CREATE TABLE IF NOT EXISTS monthly_usage (
  user_id              UUID    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  month                DATE    NOT NULL,   -- first day of the month, e.g. 2025-07-01
  total_input_tokens   BIGINT  NOT NULL DEFAULT 0,
  total_output_tokens  BIGINT  NOT NULL DEFAULT 0,
  total_cached_tokens  BIGINT  NOT NULL DEFAULT 0,
  total_cost_usd       NUMERIC(14,8) NOT NULL DEFAULT 0,
  request_count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);

CREATE INDEX IF NOT EXISTS monthly_usage_month_idx ON monthly_usage (month DESC);

-- ── response_cache ────────────────────────────────────────────────────────────
-- Semantic prompt cache. Key = SHA-256(normalize(prompt + model + context)).
-- Billing for cache hits uses cached_tokens rate (cheap) instead of input rate.
CREATE TABLE IF NOT EXISTS response_cache (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  prompt_hash   TEXT        NOT NULL UNIQUE,
  model         TEXT        NOT NULL,
  response_text TEXT        NOT NULL,
  usage_json    JSONB       NOT NULL,   -- {input_tokens, output_tokens, cached_tokens, cost_usd}
  hit_count     INTEGER     NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS response_cache_hash_idx      ON response_cache (prompt_hash);
CREATE INDEX IF NOT EXISTS response_cache_expires_at_idx ON response_cache (expires_at);

-- ── rate_limit_windows ────────────────────────────────────────────────────────
-- Postgres-backed sliding-window counters for per-user request-per-minute limits.
-- One row per (user_id, ip, window_start). Rows expire after the window closes.
-- Using a tumbling 60-second window keyed on floor(epoch / 60).
CREATE TABLE IF NOT EXISTS rate_limit_windows (
  user_id      UUID    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip           TEXT    NOT NULL DEFAULT 'unknown',
  window_start TIMESTAMPTZ NOT NULL,  -- truncated to the minute
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, ip, window_start)
);

CREATE INDEX IF NOT EXISTS rate_limit_windows_window_idx ON rate_limit_windows (window_start);
