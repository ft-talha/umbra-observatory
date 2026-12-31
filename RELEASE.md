# Umbra Release & Decisions

- Roll Number: 241890
- Model Version: logit-1

## Engineering Decisions
1. Logistic regression (logit-1) chosen over constant baseline (Brier 0.1713 vs 0.2526).
2. PostgreSQL single-transaction journal for idempotent multi-replica commands.
3. Stateless API replicas behind NGINX with Redis read cache fallback.

## AI Assistance
- Gemini used for PDF comparison, PowerShell debugging, and doc templates. Test/eval numbers run locally.
