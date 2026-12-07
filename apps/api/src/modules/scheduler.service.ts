import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as nodemailer from 'nodemailer';
import { BiClientService } from '../bi-client/bi-client.service';
import { Dataset, Notification, ScheduledJob } from '../entities/all.entities';

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectRepository(ScheduledJob) private jobRepo: Repository<ScheduledJob>,
    @InjectRepository(Dataset) private dsRepo: Repository<Dataset>,
    @InjectRepository(Notification) private notifRepo: Repository<Notification>,
    private readonly biClient: BiClientService,
  ) {}

  onModuleInit() {
    if (process.env.DISABLE_SCHEDULER === 'true') return;
    // Check due scheduled jobs every 60 seconds
    this.timer = setInterval(() => {
      this.tick().catch((err) => this.logger.error(`Scheduler tick error: ${err?.message}`));
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Evaluate simple 5-field cron expressions against current UTC minute. */
  isCronDue(cronExpr: string, now = new Date()): boolean {
    const parts = cronExpr.trim().split(/\s+/);
    if (parts.length !== 5) return false;
    const [minStr, hourStr] = parts;
    const matchPart = (expr: string, val: number) => {
      if (expr === '*') return true;
      if (expr.startsWith('*/')) {
        const step = Number(expr.slice(2));
        return step > 0 && val % step === 0;
      }
      return Number(expr) === val;
    };
    return matchPart(minStr, now.getUTCMinutes()) && matchPart(hourStr, now.getUTCHours());
  }

  async tick() {
    const now = new Date();
    const activeJobs = await this.jobRepo.find({ where: { status: 'active' } });
    for (const job of activeJobs) {
      if (!this.isCronDue(job.cronExpression, now)) continue;
      // Avoid running more than once in the same minute
      if (job.lastRunAt && now.getTime() - new Date(job.lastRunAt).getTime() < 55_000) continue;
      await this.executeJob(job);
    }
  }

  async executeJob(job: ScheduledJob): Promise<ScheduledJob> {
    try {
      let summary = `Executed ${job.jobType} (${job.cronExpression})`;

      if (job.jobType === 'anomaly_alert' && job.targetId) {
        const ds = await this.dsRepo.findOne({ where: { id: job.targetId } });
        if (ds) {
          const valCol = job.configJson?.valueColumn || 'amount';
          const res = await this.biClient.post('/internal/analytics/anomalies', {
            dataset_id: ds.biDatasetId,
            value_column: valCol,
            z_threshold: job.configJson?.zThreshold || 2.5,
          });
          summary = `Anomaly scan on ${ds.name}: ${res.anomaly_count} outliers detected.`;
        }
      } else if (job.jobType === 'threshold_alert' && job.targetId) {
        const ds = await this.dsRepo.findOne({ where: { id: job.targetId } });
        if (ds && job.configJson?.sql) {
          const res = await this.biClient.post('/internal/query/sql', {
            sql: job.configJson.sql,
            datasets: { [ds.name.replace(/[^a-zA-Z0-9_]/g, '_')]: ds.biDatasetId },
          });
          const val = Number(Object.values(res.rows?.[0] || {})[0] ?? 0);
          const threshold = Number(job.configJson.threshold ?? 0);
          summary = val > threshold
            ? `ALERT: Threshold exceeded (${val} > ${threshold}) on ${ds.name}`
            : `Threshold check OK (${val} <= ${threshold}) on ${ds.name}`;
        }
      }

      job.lastRunAt = new Date();
      job.lastError = null;
      await this.jobRepo.save(job);

      await this.notifRepo.save(
        this.notifRepo.create({
          userId: job.createdById,
          title: `Job '${job.name}' completed`,
          message: summary,
        }),
      );

      if (job.configJson?.notifyEmail) {
        await this.sendEmailNotification(job.configJson.notifyEmail, `KYRON BI — ${job.name}`, summary);
      }

      return job;
    } catch (err: any) {
      job.lastRunAt = new Date();
      job.lastError = err?.message || 'Job execution failed';
      await this.jobRepo.save(job);
      return job;
    }
  }

  async sendEmailNotification(to: string, subject: string, text: string): Promise<{ sent: boolean; mode: string }> {
    const host = process.env.SMTP_HOST;
    if (!host) {
      this.logger.log(`[SMTP Dry-Run] To=${to} Subject="${subject}" Body="${text}"`);
      return { sent: false, mode: 'dry_run_no_smtp_configured' };
    }
    const transporter = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
    });
    await transporter.sendMail({
      from: process.env.SMTP_FROM || 'noreply@kyronbi.local',
      to,
      subject,
      text,
    });
    return { sent: true, mode: 'smtp' };
  }
}
