import 'dotenv/config';
import { DataSource } from 'typeorm';
import {
  AiConversation,
  AuditLog,
  Comment,
  Dashboard,
  Dataset,
  Notification,
  Organization,
  Project,
  ScheduledJob,
  SemanticModel,
  User,
  Workspace,
} from './entities/all.entities';
import { InitialSchema1700000000000 } from './migrations/1700000000000-InitialSchema';

const useSqlite = process.env.DB_TYPE === 'sqlite' || !process.env.DATABASE_URL;

export const AppDataSource = new DataSource(
  useSqlite
    ? {
        type: 'sqlite',
        database: process.env.SQLITE_DB_PATH || './kyron_local.sqlite',
        entities: [
          Organization,
          User,
          Workspace,
          Project,
          Dataset,
          SemanticModel,
          Dashboard,
          Comment,
          ScheduledJob,
          AuditLog,
          Notification,
          AiConversation,
        ],
        migrations: [InitialSchema1700000000000],
      }
    : {
        type: 'postgres',
        url: process.env.DATABASE_URL,
        entities: [
          Organization,
          User,
          Workspace,
          Project,
          Dataset,
          SemanticModel,
          Dashboard,
          Comment,
          ScheduledJob,
          AuditLog,
          Notification,
          AiConversation,
        ],
        migrations: [InitialSchema1700000000000],
      },
);
