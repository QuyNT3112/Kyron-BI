# KYRON BI — Database Schema

Application metadata is stored in PostgreSQL (managed by TypeORM entities in `apps/api/src/entities/all.entities.ts`):

- `organizations`: `id (uuid)`, `name`, `createdAt`
- `users`: `id (uuid)`, `email (unique)`, `name`, `passwordHash`, `role`, `organizationId`, `createdAt`
- `workspaces`: `id (uuid)`, `name`, `description`, `organizationId`, `ownerId`, `isShared`, `createdAt`
- `projects`: `id (uuid)`, `name`, `description`, `workspaceId`, `ownerId`, `isArchived`, `createdAt`, `updatedAt`
- `datasets`: `id (uuid)`, `name`, `description`, `projectId`, `biDatasetId`, `sourceType`, `rowCount`, `columnCount`, `schemaJson`, `etlStepsJson`, `isSynthetic`, `createdById`, `createdAt`, `updatedAt`
- `semantic_models`: `id (uuid)`, `name`, `projectId`, `tablesJson`, `relationshipsJson`, `measuresJson`, `hierarchiesJson`, `rlsPoliciesJson`, `updatedAt`
- `dashboards`: `id (uuid)`, `title`, `description`, `projectId`, `ownerId`, `specJson`, `bookmarksJson`, `isFavorite`, `isShared`, `version`, `createdAt`, `updatedAt`
- `comments`: `id (uuid)`, `dashboardId`, `userId`, `userName`, `content`, `visualId`, `createdAt`
- `scheduled_jobs`: `id (uuid)`, `name`, `projectId`, `jobType`, `cronExpression`, `targetId`, `configJson`, `status`, `lastRunAt`, `lastError`, `createdById`, `createdAt`
- `audit_logs`: `id (uuid)`, `userId`, `userEmail`, `action`, `resourceType`, `resourceId`, `detailsJson`, `correlationId`, `createdAt`
- `notifications`: `id (uuid)`, `userId`, `title`, `message`, `isRead`, `createdAt`
- `ai_conversations`: `id (uuid)`, `projectId`, `userId`, `title`, `messagesJson`, `createdAt`, `updatedAt`

Analytical dataset rows are **not** stored in PostgreSQL rows; they are stored as columnar Parquet files under `DATA_DIR/datasets/<biDatasetId>/` and queried via DuckDB + Apache Arrow.
