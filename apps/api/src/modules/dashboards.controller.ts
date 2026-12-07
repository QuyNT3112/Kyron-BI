import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Comment, Dashboard, Notification, ScheduledJob, User } from '../entities/all.entities';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { SchedulerService } from './scheduler.service';

@Controller()
@UseGuards(AuthGuard('jwt'))
export class DashboardsController {
  constructor(
    @InjectRepository(Dashboard) private dashRepo: Repository<Dashboard>,
    @InjectRepository(Comment) private commentRepo: Repository<Comment>,
    @InjectRepository(ScheduledJob) private jobRepo: Repository<ScheduledJob>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
    @InjectRepository(Notification) private notifRepo: Repository<Notification>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private readonly realtime: RealtimeGateway,
    private readonly scheduler: SchedulerService,
  ) {}

  @Get('dashboards')
  listDashboards(@Query('projectId') projectId?: string) {
    if (projectId) return this.dashRepo.find({ where: { projectId }, order: { updatedAt: 'DESC' } });
    return this.dashRepo.find({ order: { updatedAt: 'DESC' } });
  }

  @Get('dashboards/:id')
  async getDashboard(@Param('id') id: string) {
    const d = await this.dashRepo.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Dashboard not found');
    return d;
  }

  @Post('dashboards')
  async createDashboard(
    @Body() body: { title: string; description?: string; projectId: string; specJson: any },
    @Req() req: any,
  ) {
    const d = await this.dashRepo.save(
      this.dashRepo.create({
        title: body.title,
        description: body.description,
        projectId: body.projectId,
        ownerId: req.user.userId,
        specJson: body.specJson || { pages: [{ id: 'page_1', name: 'Overview', visuals: [], filters: [] }] },
        bookmarksJson: [],
      }),
    );
    await this.auditRepo.save(
      this.auditRepo.create({
        userId: req.user.userId,
        userEmail: req.user.email,
        action: 'CREATE_DASHBOARD',
        resourceType: 'dashboard',
        resourceId: d.id,
        detailsJson: { title: d.title },
      }),
    );
    return d;
  }

  @Patch('dashboards/:id')
  async updateDashboard(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const d = await this.dashRepo.findOne({ where: { id } });
    if (!d) throw new NotFoundException('Dashboard not found');
    if (body.title !== undefined) d.title = body.title;
    if (body.description !== undefined) d.description = body.description;
    if (body.specJson !== undefined) {
      d.specJson = body.specJson;
      d.version += 1;
    }
    if (body.bookmarksJson !== undefined) d.bookmarksJson = body.bookmarksJson;
    if (body.isFavorite !== undefined) d.isFavorite = body.isFavorite;
    if (body.isShared !== undefined) d.isShared = body.isShared;

    const saved = await this.dashRepo.save(d);
    this.realtime.emitDashboardUpdate(id, { version: saved.version, updatedBy: req.user.name });
    return saved;
  }

  @Delete('dashboards/:id')
  async deleteDashboard(@Param('id') id: string) {
    await this.dashRepo.delete({ id });
    return { deleted: true };
  }

  // Comments
  @Get('dashboards/:id/comments')
  listComments(@Param('id') dashboardId: string) {
    return this.commentRepo.find({ where: { dashboardId }, order: { createdAt: 'ASC' } });
  }

  @Post('dashboards/:id/comments')
  async addComment(
    @Param('id') dashboardId: string,
    @Body() body: { content: string; visualId?: string },
    @Req() req: any,
  ) {
    const c = await this.commentRepo.save(
      this.commentRepo.create({
        dashboardId,
        userId: req.user.userId,
        userName: req.user.name,
        content: body.content,
        visualId: body.visualId,
      }),
    );
    this.realtime.emitCommentAdded(dashboardId, c);
    return c;
  }

  // Automation / Scheduled Jobs
  @Get('automation/jobs')
  listJobs(@Query('projectId') projectId?: string) {
    if (projectId) return this.jobRepo.find({ where: { projectId }, order: { createdAt: 'DESC' } });
    return this.jobRepo.find({ order: { createdAt: 'DESC' } });
  }

  @Post('automation/jobs')
  async createJob(@Body() body: any, @Req() req: any) {
    const job = await this.jobRepo.save(
      this.jobRepo.create({
        name: body.name,
        projectId: body.projectId,
        jobType: body.jobType || 'dataset_refresh',
        cronExpression: body.cronExpression || '0 6 * * *',
        targetId: body.targetId,
        configJson: body.configJson || {},
        createdById: req.user.userId,
      }),
    );
    return job;
  }

  @Post('automation/jobs/:id/run')
  async runJobNow(@Param('id') id: string) {
    const job = await this.jobRepo.findOne({ where: { id } });
    if (!job) throw new NotFoundException('Job not found');
    return this.scheduler.executeJob(job);
  }

  @Delete('automation/jobs/:id')
  async deleteJob(@Param('id') id: string) {
    await this.jobRepo.delete({ id });
    return { deleted: true };
  }

  // Governance & Admin
  @Get('admin/audit-logs')
  listAuditLogs() {
    return this.auditRepo.find({ order: { createdAt: 'DESC' }, take: 100 });
  }

  @Get('admin/users')
  async listUsers() {
    const users = await this.userRepo.find({ order: { createdAt: 'DESC' } });
    return users.map(({ passwordHash, ...safe }) => safe);
  }

  @Patch('notifications/:id/read')
  async markNotificationRead(@Param('id') id: string) {
    await this.notifRepo.update({ id }, { isRead: true });
    return { ok: true };
  }
}
