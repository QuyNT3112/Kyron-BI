# KYRON BI — API Documentation

## NestJS Public API (`/api/v1`)
Interactive Swagger docs are served at `http://localhost:4000/api/docs`.

- **Auth**: `POST /auth/register`, `POST /auth/login`, `GET /auth/me`
- **Home & Workspaces**: `GET /home`, `GET/POST /workspaces`, `GET/POST /projects`, `PATCH/DELETE /projects/:id`, `POST /projects/:id/duplicate`
- **Datasets & Ingestion**: `GET /datasets`, `POST /datasets/upload`, `GET /datasets/:id/preview`, `GET /datasets/:id/profile`, `POST /datasets/:id/etl/execute`, `POST /datasets/:id/etl/ai-propose`, `POST /datasets/:id/export`
- **Connectors & Interop**: `POST /datasets/connectors/test`, `POST /datasets/connectors/tables`, `POST /datasets/connectors/import`, `POST /datasets/powerbi/inspect`, `POST /datasets/banking/seed`, `GET /datasets/banking/templates`
- **BI, Modeling & Semantic**: `POST /bi/query/sql`, `GET /bi/semantic-models`, `PUT /bi/semantic-models/:id`, `POST /bi/semantic-models/:id/query`, `POST /bi/modeling/suggest-relationships`, `POST /bi/modeling/date-table`
- **AI & Analytics**: `GET /bi/ai/ollama-status`, `POST /bi/ai/nl-query`, `POST /bi/ai/generate-dashboard`, `POST /bi/ai/refine-dashboard`, `POST /bi/analytics/:type`
- **Dashboards & Governance**: `GET/POST /dashboards`, `GET/PATCH/DELETE /dashboards/:id`, `GET/POST /dashboards/:id/comments`, `GET/POST /automation/jobs`, `POST /automation/jobs/:id/run`, `GET /admin/audit-logs`, `GET /admin/users`

## FastAPI Internal API (`/internal/*`)
Interactive OpenAPI docs are served at `http://localhost:8000/docs`. All `/internal/*` routes require `X-Internal-Service-Token`.
