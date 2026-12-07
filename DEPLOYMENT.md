# KYRON BI — Production Deployment Guide

## Docker Compose
1. Copy `.env.example` to `.env` and replace all `change_me` secrets (`POSTGRES_PASSWORD`, `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN`).
2. Start all services:
   ```bash
   docker compose up -d --build
   ```
3. Verify health checks:
   - `http://localhost:4000/health` (NestJS)
   - `http://localhost:8000/health` (FastAPI)
   - `http://localhost:5173` (Nginx + React)
4. Pull a local LLM in Ollama (optional):
   ```bash
   docker exec -it kyron-ollama ollama pull llama3.1:8b
   ```
