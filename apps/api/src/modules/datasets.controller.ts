import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectRepository } from '@nestjs/typeorm';
import { Response } from 'express';
import { Repository } from 'typeorm';
import { BiClientService } from '../bi-client/bi-client.service';
import { AuditLog, Dataset } from '../entities/all.entities';

@Controller('datasets')
@UseGuards(AuthGuard('jwt'))
export class DatasetsController {
  constructor(
    @InjectRepository(Dataset) private dsRepo: Repository<Dataset>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
    private readonly biClient: BiClientService,
  ) {}

  @Get()
  listDatasets(@Query('projectId') projectId?: string) {
    if (projectId) {
      return this.dsRepo.find({ where: { projectId }, order: { updatedAt: 'DESC' } });
    }
    return this.dsRepo.find({ order: { updatedAt: 'DESC' } });
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 200 * 1024 * 1024 } }))
  async uploadDataset(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { projectId: string; name?: string; sheetName?: string; delimiter?: string },
    @Req() req: any,
  ) {
    const res = await this.biClient.uploadFile('/internal/datasets/upload', file, {
      sheet_name: body.sheetName,
      delimiter: body.delimiter,
    });

    const ds = await this.dsRepo.save(
      this.dsRepo.create({
        name: body.name || file.originalname.replace(/\.[^/.]+$/, ''),
        projectId: body.projectId,
        biDatasetId: res.dataset_id,
        sourceType: 'file',
        rowCount: res.profile?.row_count || 0,
        columnCount: res.profile?.column_count || 0,
        schemaJson: res.profile,
        etlStepsJson: [],
        createdById: req.user.userId,
      }),
    );

    await this.auditRepo.save(
      this.auditRepo.create({
        userId: req.user.userId,
        userEmail: req.user.email,
        action: 'UPLOAD_DATASET',
        resourceType: 'dataset',
        resourceId: ds.id,
        detailsJson: { name: ds.name, rows: ds.rowCount },
      }),
    );

    return { dataset: ds, preview_rows: res.preview_rows, ingestion_metadata: res.ingestion_metadata };
  }

  @Get(':id/preview')
  async previewDataset(@Param('id') id: string, @Query('limit') limit = 100, @Query('offset') offset = 0) {
    const ds = await this.dsRepo.findOne({ where: { id } });
    if (!ds) throw new NotFoundException('Dataset not found');
    return this.biClient.get(`/internal/datasets/${ds.biDatasetId}/preview`, { limit, offset });
  }

  @Get(':id/profile')
  async profileDataset(@Param('id') id: string) {
    const ds = await this.dsRepo.findOne({ where: { id } });
    if (!ds) throw new NotFoundException('Dataset not found');
    return this.biClient.get(`/internal/datasets/${ds.biDatasetId}/profile`);
  }

  @Post(':id/etl/execute')
  async executeEtl(@Param('id') id: string, @Body() body: { steps: any[]; commit?: boolean }, @Req() req: any) {
    const ds = await this.dsRepo.findOne({ where: { id } });
    if (!ds) throw new NotFoundException('Dataset not found');

    const res = await this.biClient.post('/internal/etl/execute', {
      dataset_id: ds.biDatasetId,
      steps: body.steps,
      commit: !!body.commit,
    });

    if (body.commit) {
      ds.etlStepsJson = body.steps;
      ds.rowCount = res.profile?.row_count ?? ds.rowCount;
      ds.columnCount = res.profile?.column_count ?? ds.columnCount;
      ds.schemaJson = res.profile;
      await this.dsRepo.save(ds);

      await this.auditRepo.save(
        this.auditRepo.create({
          userId: req.user.userId,
          userEmail: req.user.email,
          action: 'COMMIT_ETL_PIPELINE',
          resourceType: 'dataset',
          resourceId: ds.id,
          detailsJson: { stepsCount: body.steps.length },
        }),
      );
    }

    return res;
  }

  @Post(':id/etl/ai-propose')
  async aiProposeCleaning(@Param('id') id: string, @Body() body: { instruction?: string }) {
    const ds = await this.dsRepo.findOne({ where: { id } });
    if (!ds) throw new NotFoundException('Dataset not found');
    return this.biClient.post('/internal/etl/ai-propose', {
      dataset_id: ds.biDatasetId,
      instruction: body.instruction,
    });
  }

  @Post(':id/export')
  async exportDataset(@Param('id') id: string, @Body() body: { format: string; title?: string }, @Res() res: Response) {
    const ds = await this.dsRepo.findOne({ where: { id } });
    if (!ds) throw new NotFoundException('Dataset not found');
    const result = await this.biClient.downloadBinary(`/internal/datasets/${ds.biDatasetId}/export`, {
      format: body.format || 'csv',
      title: body.title || ds.name,
      subtitle: `KYRON BI Export — ${ds.rowCount} rows`,
    });
    res.setHeader('Content-Type', String(result.contentType || 'application/octet-stream'));
    if (result.disposition) res.setHeader('Content-Disposition', String(result.disposition));
    res.send(result.buffer);
  }

  @Post('connectors/test')
  testConnector(@Body() body: any) {
    return this.biClient.post('/internal/connectors/test', body);
  }

  @Post('connectors/tables')
  listConnectorTables(@Body() body: any) {
    return this.biClient.post('/internal/connectors/tables', body);
  }

  @Post('connectors/import')
  async importConnector(@Body() body: any, @Req() req: any) {
    const res = await this.biClient.post('/internal/connectors/import', body);
    const ds = await this.dsRepo.save(
      this.dsRepo.create({
        name: body.name || body.table_name || 'Connected Dataset',
        projectId: body.projectId,
        biDatasetId: res.dataset_id,
        sourceType: body.connector_type,
        rowCount: res.profile?.row_count || 0,
        columnCount: res.profile?.column_count || 0,
        schemaJson: res.profile,
        createdById: req.user.userId,
      }),
    );
    return { dataset: ds, preview_rows: res.preview_rows };
  }

  @Post('banking/seed')
  async seedBankingSamples(@Body() body: { projectId: string }, @Req() req: any) {
    const res = await this.biClient.post('/internal/banking/seed-samples', {});
    const created: Dataset[] = [];
    for (const [name, info] of Object.entries<any>(res.datasets || {})) {
      let existing = await this.dsRepo.findOne({ where: { biDatasetId: info.dataset_id, projectId: body.projectId } });
      if (!existing) {
        existing = await this.dsRepo.save(
          this.dsRepo.create({
            name,
            description: info.disclaimer,
            projectId: body.projectId,
            biDatasetId: info.dataset_id,
            sourceType: 'synthetic_banking',
            rowCount: info.profile?.row_count || 0,
            columnCount: info.profile?.column_count || 0,
            schemaJson: info.profile,
            isSynthetic: true,
            createdById: req.user.userId,
          }),
        );
      }
      created.push(existing);
    }
    return { datasets: created };
  }

  @Get('banking/templates')
  getBankingTemplates() {
    return this.biClient.get('/internal/banking/templates');
  }

  @Post('powerbi/inspect')
  @UseInterceptors(FileInterceptor('file'))
  inspectPowerBi(@UploadedFile() file: Express.Multer.File) {
    return this.biClient.uploadFile('/internal/powerbi/inspect', file);
  }

  @Delete(':id')
  async deleteDataset(@Param('id') id: string) {
    await this.dsRepo.delete({ id });
    return { deleted: true };
  }
}
