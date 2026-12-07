import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1700000000000 implements MigrationInterface {
  name = 'InitialSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const isPostgres = queryRunner.connection.options.type === 'postgres';
    const uuidType = isPostgres ? 'uuid' : 'varchar';
    const tsType = isPostgres ? 'TIMESTAMP' : 'datetime';
    const nowDefault = isPostgres ? 'now()' : 'CURRENT_TIMESTAMP';

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "organizations" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL UNIQUE,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" ${uuidType} PRIMARY KEY,
        "email" varchar NOT NULL UNIQUE,
        "name" varchar NOT NULL,
        "passwordHash" varchar NOT NULL,
        "role" varchar NOT NULL DEFAULT 'analyst',
        "organizationId" varchar,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "workspaces" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL,
        "description" varchar,
        "organizationId" varchar,
        "ownerId" varchar NOT NULL,
        "isShared" boolean NOT NULL DEFAULT false,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "projects" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL,
        "description" varchar,
        "workspaceId" varchar NOT NULL,
        "ownerId" varchar NOT NULL,
        "isArchived" boolean NOT NULL DEFAULT false,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault},
        "updatedAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "datasets" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL,
        "description" varchar,
        "projectId" varchar NOT NULL,
        "biDatasetId" varchar NOT NULL,
        "sourceType" varchar NOT NULL DEFAULT 'file',
        "rowCount" integer NOT NULL DEFAULT 0,
        "columnCount" integer NOT NULL DEFAULT 0,
        "schemaJson" text,
        "etlStepsJson" text,
        "isSynthetic" boolean NOT NULL DEFAULT false,
        "createdById" varchar NOT NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault},
        "updatedAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "semantic_models" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL,
        "projectId" varchar NOT NULL,
        "tablesJson" text,
        "relationshipsJson" text,
        "measuresJson" text,
        "hierarchiesJson" text,
        "rlsPoliciesJson" text,
        "updatedAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "dashboards" (
        "id" ${uuidType} PRIMARY KEY,
        "title" varchar NOT NULL,
        "description" varchar,
        "projectId" varchar NOT NULL,
        "ownerId" varchar NOT NULL,
        "specJson" text NOT NULL,
        "bookmarksJson" text,
        "isFavorite" boolean NOT NULL DEFAULT false,
        "isShared" boolean NOT NULL DEFAULT false,
        "version" integer NOT NULL DEFAULT 1,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault},
        "updatedAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "comments" (
        "id" ${uuidType} PRIMARY KEY,
        "dashboardId" varchar NOT NULL,
        "userId" varchar NOT NULL,
        "userName" varchar NOT NULL,
        "content" varchar NOT NULL,
        "visualId" varchar,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "scheduled_jobs" (
        "id" ${uuidType} PRIMARY KEY,
        "name" varchar NOT NULL,
        "projectId" varchar NOT NULL,
        "jobType" varchar NOT NULL,
        "cronExpression" varchar NOT NULL,
        "targetId" varchar,
        "configJson" text,
        "status" varchar NOT NULL DEFAULT 'active',
        "lastRunAt" ${tsType},
        "lastError" varchar,
        "createdById" varchar NOT NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" ${uuidType} PRIMARY KEY,
        "userId" varchar,
        "userEmail" varchar,
        "action" varchar NOT NULL,
        "resourceType" varchar NOT NULL,
        "resourceId" varchar,
        "detailsJson" text,
        "correlationId" varchar,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "notifications" (
        "id" ${uuidType} PRIMARY KEY,
        "userId" varchar NOT NULL,
        "title" varchar NOT NULL,
        "message" varchar NOT NULL,
        "isRead" boolean NOT NULL DEFAULT false,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ai_conversations" (
        "id" ${uuidType} PRIMARY KEY,
        "projectId" varchar NOT NULL,
        "userId" varchar NOT NULL,
        "title" varchar NOT NULL,
        "messagesJson" text NOT NULL,
        "createdAt" ${tsType} NOT NULL DEFAULT ${nowDefault},
        "updatedAt" ${tsType} NOT NULL DEFAULT ${nowDefault}
      )
    `);

    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_datasets_project" ON "datasets" ("projectId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_dashboards_project" ON "dashboards" ("projectId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_audit_created" ON "audit_logs" ("createdAt")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ai_conversations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "notifications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "scheduled_jobs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "comments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "dashboards"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "semantic_models"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "datasets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "projects"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "workspaces"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "users"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "organizations"`);
  }
}
