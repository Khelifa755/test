# TunisCode AI Gateway

The AI Gateway sits between the TunisCode CLI clients and the upstream AI provider (OpenRouter). It is responsible for all identity, billing, and abuse prevention. The CLI never sees the OpenRouter API key.

## Request Lifecycle

When a `POST /v1/ai/complete` request hits the gateway, it goes through the following chain:

1. **Auth & Identity (`requireAuth`)**: Verifies the RS256 JWT. Extracts `user_id` and `device_id`.
2. **Rate Limiting (`pgRateLimit`)**: Checks a Postgres-backed tumbling window (e.g. 10 requests per minute per IP + user). If exceeded, rejects with `429 Too Many Requests`.
3. **Subscription Check (`requireSubscription`)**: Reads the `subscriptions` table. If the account is `suspended`, rejects with `403 Forbidden`. Sets the user's tier and monthly token budget on the request context.
4. **Token Quota Pre-check**: Uses a fast character-based estimator to guess the input tokens of the prompt. It adds the max output tokens for the assigned model. If the estimated total plus the user's current monthly usage exceeds their `token_budget_monthly`, it rejects with `402 Payment Required` before calling OpenRouter. It also enforces hard per-request input/output caps.
5. **Cache Lookup**: Computes a SHA-256 hash of the normalized prompt, context, and model. If a valid, non-expired cache entry exists in `response_cache`, it streams that back immediately and charges the cheap `cached_tokens` rate.
6. **Routing (`resolveModel`)**: Maps the user's tier (`free`, `40dt`, `80dt`) to a primary and fallback model (e.g. `minimax-m3:cloud` vs `qwen-2.5-coder-32b-instruct`).
7. **OpenRouter Call**: Makes the actual HTTP request to OpenRouter using the server-held `OPENROUTER_API_KEY`. It streams the response chunks directly back to the client via SSE for zero-buffering latency.
8. **Token Accounting & Ledger**: Once the stream ends, it parses the actual `usage` metadata returned by OpenRouter (which is the only authoritative source of truth). It calculates the cost in USD based on the `PRICING_TABLE`, handling cache discounts.
9. **Quota Update**: It writes a permanent, immutable row to `ai_requests` (the ledger) and upserts the rolling aggregate in `monthly_usage`.
10. **Client Response**: Appends a final SSE event `usage` so the CLI can display cosmetic token stats to the user.

## Abuse Prevention

- The gateway fails closed: if it cannot read the DB or estimate tokens, it rejects the request.
- The immutable `ai_requests` ledger tracks failed/rejected attempts alongside successes, allowing offline abuse analysis (e.g. identifying IPs attempting to brute-force prompts).
- Subscriptions can be marked `status = 'suspended'` via the admin dashboard, cutting off access instantly without waiting for JWT expiration.
