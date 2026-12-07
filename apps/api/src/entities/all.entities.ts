import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  name: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  @Column()
  name: string;

  @Column()
  passwordHash: string;

  @Column({ default: 'analyst' })
  role: string; // admin | analyst | viewer

  @Column({ nullable: true })
  organizationId: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('workspaces')
export class Workspace {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  description: string;

  @Column({ nullable: true })
  organizationId: string;

  @Column()
  ownerId: string;

  @Column({ default: false })
  isShared: boolean;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('projects')
export class Project {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  description: string;

  @Column()
  workspaceId: string;

  @Column()
  ownerId: string;

  @Column({ default: false })
  isArchived: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('datasets')
export class Dataset {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  description: string;

  @Column()
  projectId: string;

  @Column()
  biDatasetId: string;

  @Column({ default: 'file' })
  sourceType: string;

  @Column({ default: 0 })
  rowCount: number;

  @Column({ default: 0 })
  columnCount: number;

  @Column({ type: 'simple-json', nullable: true })
  schemaJson: any;

  @Column({ type: 'simple-json', nullable: true })
  etlStepsJson: any[];

  @Column({ default: false })
  isSynthetic: boolean;

  @Column()
  createdById: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('semantic_models')
export class SemanticModel {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  projectId: string;

  @Column({ type: 'simple-json', nullable: true })
  tablesJson: any[];

  @Column({ type: 'simple-json', nullable: true })
  relationshipsJson: any[];

  @Column({ type: 'simple-json', nullable: true })
  measuresJson: any[];

  @Column({ type: 'simple-json', nullable: true })
  hierarchiesJson: any[];

  @Column({ type: 'simple-json', nullable: true })
  rlsPoliciesJson: any[];

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('dashboards')
export class Dashboard {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  title: string;

  @Column({ nullable: true })
  description: string;

  @Column()
  projectId: string;

  @Column()
  ownerId: string;

  @Column({ type: 'simple-json' })
  specJson: any;

  @Column({ type: 'simple-json', nullable: true })
  bookmarksJson: any[];

  @Column({ default: false })
  isFavorite: boolean;

  @Column({ default: false })
  isShared: boolean;

  @Column({ default: 1 })
  version: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity('comments')
export class Comment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  dashboardId: string;

  @Column()
  userId: string;

  @Column()
  userName: string;

  @Column()
  content: string;

  @Column({ nullable: true })
  visualId: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('scheduled_jobs')
export class ScheduledJob {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  projectId: string;

  @Column()
  jobType: string; // dataset_refresh | report_export | anomaly_alert

  @Column()
  cronExpression: string;

  @Column({ nullable: true })
  targetId: string;

  @Column({ type: 'simple-json', nullable: true })
  configJson: any;

  @Column({ default: 'active' })
  status: string;

  @Column({ nullable: true })
  lastRunAt: Date;

  @Column({ nullable: true })
  lastError: string;

  @Column()
  createdById: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ nullable: true })
  userId: string;

  @Column({ nullable: true })
  userEmail: string;

  @Column()
  action: string;

  @Column()
  resourceType: string;

  @Column({ nullable: true })
  resourceId: string;

  @Column({ type: 'simple-json', nullable: true })
  detailsJson: any;

  @Column({ nullable: true })
  correlationId: string;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  title: string;

  @Column()
  message: string;

  @Column({ default: false })
  isRead: boolean;

  @CreateDateColumn()
  createdAt: Date;
}

@Entity('ai_conversations')
export class AiConversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  projectId: string;

  @Column()
  userId: string;

  @Column()
  title: string;

  @Column({ type: 'simple-json' })
  messagesJson: any[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
