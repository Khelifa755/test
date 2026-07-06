-- Additional indexes for admin dashboard monitoring queries

-- Speeds up queries scanning for rejected requests by reason (Abuse view)
CREATE INDEX IF NOT EXISTS ai_requests_status_reason_idx 
ON ai_requests(status, reject_reason, created_at DESC);

-- Speeds up querying costs grouped by model over time (Cost Breakdown view)
CREATE INDEX IF NOT EXISTS ai_requests_model_created_at_idx 
ON ai_requests(model, created_at DESC);
