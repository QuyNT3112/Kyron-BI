import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog, Dashboard, Dataset, Notification, Project, Workspace } from '../entities/all.entities';

@Controller()
@UseGuards(AuthGuard('jwt'))
export class WorkspacesController {
  constructor(
    @InjectRepository(Workspace) private wsRepo: Repository<Workspace>,
    @InjectRepository(Project) private projRepo: Repository<Project>,
    @InjectRepository(Dashboard) private dashRepo: Repository<Dashboard>,
    @InjectRepository(Dataset) private dsRepo: Repository<Dataset>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
    @InjectRepository(Notification) private notifRepo: Repository<Notification>,
  ) {}

  @Get('home')
  async getHomeSummary(@Req() req: any) {
    const userId = req.user.userId;
    const [workspaces, projects, dashboards, datasets, recentActivity, notifications] = await Promise.all([
      this.wsRepo.find({ order: { createdAt: 'DESC' } }),
      this.projRepo.find({ where: { isArchived: false }, order: { updatedAt: 'DESC' }, take: 8 }),
      this.dashRepo.find({ order: { updatedAt: 'DESC' }, take: 8 }),
      this.dsRepo.find({ order: { updatedAt: 'DESC' }, take: 8 }),
      this.auditRepo.find({ order: { createdAt: 'DESC' }, take: 12 }),
      this.notifRepo.find({ where: { userId }, order: { createdAt: 'DESC' }, take: 10 }),
    ]);

    return {
      workspaces,
      recentProjects: projects,
      recentDashboards: dashboards,
      favoriteDashboards: dashboards.filter((d) => d.isFavorite),
      recentDatasets: datasets,
      recentActivity,
      notifications,
    };
  }

  @Get('workspaces')
  listWorkspaces() {
    return this.wsRepo.find({ order: { createdAt: 'DESC' } });
  }

  @Post('workspaces')
  async createWorkspace(@Body() body: { name: string; description?: string; isShared?: boolean }, @Req() req: any) {
    const ws = await this.wsRepo.save(
      this.wsRepo.create({
        name: body.name,
        description: body.description,
        isShared: !!body.isShared,
        ownerId: req.user.userId,
        organizationId: req.user.organizationId,
      }),
    );
    await this.auditRepo.save(
      this.auditRepo.create({
        userId: req.user.userId,
        userEmail: req.user.email,
        action: 'CREATE_WORKSPACE',
        resourceType: 'workspace',
        resourceId: ws.id,
        detailsJson: { name: ws.name },
      }),
    );
    return ws;
  }

  @Get('projects')
  listProjects() {
    return this.projRepo.find({ order: { updatedAt: 'DESC' } });
  }

  @Post('projects')
  async createProject(@Body() body: { name: string; description?: string; workspaceId: string }, @Req() req: any) {
    const proj = await this.projRepo.save(
      this.projRepo.create({
        name: body.name,
        description: body.description,
        workspaceId: body.workspaceId,
        ownerId: req.user.userId,
      }),
    );
    await this.auditRepo.save(
      this.auditRepo.create({
        userId: req.user.userId,
        userEmail: req.user.email,
        action: 'CREATE_PROJECT',
        resourceType: 'project',
        resourceId: proj.id,
        detailsJson: { name: proj.name },
      }),
    );
    return proj;
  }

  @Patch('projects/:id')
  async updateProject(
    @Param('id') id: string,
    @Body() body: { name?: string; description?: string; isArchived?: boolean },
  ) {
    const proj = await this.projRepo.findOne({ where: { id } });
    if (!proj) throw new NotFoundException('Project not found');
    if (body.name !== undefined) proj.name = body.name;
    if (body.description !== undefined) proj.description = body.description;
    if (body.isArchived !== undefined) proj.isArchived = body.isArchived;
    return this.projRepo.save(proj);
  }

  @Post('projects/:id/duplicate')
  async duplicateProject(@Param('id') id: string, @Req() req: any) {
    const orig = await this.projRepo.findOne({ where: { id } });
    if (!orig) throw new NotFoundException('Project not found');
    return this.projRepo.save(
      this.projRepo.create({
        name: `${orig.name} (Copy)`,
        description: orig.description,
        workspaceId: orig.workspaceId,
        ownerId: req.user.userId,
      }),
    );
  }

  @Delete('projects/:id')
  async deleteProject(@Param('id') id: string) {
    await this.projRepo.delete({ id });
    return { deleted: true };
  }
}
