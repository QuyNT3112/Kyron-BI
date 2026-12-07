import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ThrottlerModule } from '@nestjs/throttler';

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
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { JwtStrategy } from './auth/jwt.strategy';
import { BiClientService } from './bi-client/bi-client.service';
import { WorkspacesController } from './modules/workspaces.controller';
import { DatasetsController } from './modules/datasets.controller';
import { BiController } from './modules/bi.controller';
import { DashboardsController } from './modules/dashboards.controller';
import { SchedulerService } from './modules/scheduler.service';
import { RealtimeGateway } from './realtime/realtime.gateway';
import { InitialSchema1700000000000 } from './migrations/1700000000000-InitialSchema';

const ALL_ENTITIES = [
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
];

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 300 }]),
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const useSqlite = process.env.DB_TYPE === 'sqlite' || !process.env.DATABASE_URL;
        const runMigrations = process.env.RUN_MIGRATIONS === 'true';
        return useSqlite
          ? {
              type: 'sqlite',
              database: process.env.SQLITE_DB_PATH || './kyron_local.sqlite',
              entities: ALL_ENTITIES,
              migrations: [InitialSchema1700000000000],
              migrationsRun: runMigrations,
              synchronize: !runMigrations,
            }
          : {
              type: 'postgres',
              url: process.env.DATABASE_URL,
              entities: ALL_ENTITIES,
              migrations: [InitialSchema1700000000000],
              migrationsRun: runMigrations,
              synchronize: !runMigrations && process.env.NODE_ENV !== 'production',
            };
      },
    }),
    TypeOrmModule.forFeature(ALL_ENTITIES),
    PassportModule,
    JwtModule.register({
      secret: process.env.JWT_SECRET || 'kyron_jwt_secret_change_in_production_32chars',
      signOptions: { expiresIn: process.env.JWT_EXPIRES_IN || '24h' },
    }),
  ],
  controllers: [
    AuthController,
    WorkspacesController,
    DatasetsController,
    BiController,
    DashboardsController,
  ],
  providers: [AuthService, JwtStrategy, BiClientService, RealtimeGateway, SchedulerService],
})
export class AppModule {}
