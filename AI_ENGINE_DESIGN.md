# KYRON BI — AI Engine Design

## Local-First AI with Ollama + Graceful Fallback
- Connects to Ollama at `OLLAMA_BASE_URL` (default `http://localhost:11434`) using configurable models (default `llama3.1:8b`).
- When Ollama is offline or unreachable, `apps/bi-engine/app/services/ai_service.py` automatically falls back to a deterministic, schema-aware NL-to-SQL generator so KYRON BI remains 100% usable without paid APIs or local GPU requirements.

## Security & Explainability
- LLM outputs are never executed directly against unrestricted databases; generated SQL is validated by `validate_readonly_sql()` and executed only against registered Arrow/DuckDB views.
- Responses explicitly tag data classification (`calculated_metrics_from_actual_observations`, `forecasts_and_actuals`, `statistical_estimates`, `hypothetical_simulation`).
- AI Dashboard Generator produces validated JSON specs (`pages`, `visuals`, `filters`) rather than executable JavaScript.
