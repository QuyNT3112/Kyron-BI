import { Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BiClientService } from '../bi-client/bi-client.service';
import { AiConversation, AuditLog, Dataset, SemanticModel } from '../entities/all.entities';

@Controller('bi')
@UseGuards(AuthGuard('jwt'))
export class BiController {
  constructor(
    @InjectRepository(Dataset) private dsRepo: Repository<Dataset>,
    @InjectRepository(SemanticModel) private modelRepo: Repository<SemanticModel>,
    @InjectRepository(AiConversation) private aiConvRepo: Repository<AiConversation>,
    @InjectRepository(AuditLog) private auditRepo: Repository<AuditLog>,
    private readonly biClient: BiClientService,
  ) {}

  private async resolveBiDatasetIds(datasetMap: Record<string, string>) {
    const resolved: Record<string, string> = {};
    for (const [alias, id] of Object.entries(datasetMap)) {
      const ds = await this.dsRepo.findOne({ where: [{ id }, { biDatasetId: id }] });
      resolved[alias] = ds ? ds.biDatasetId : id;
    }
    return resolved;
  }

  @Post('query/sql')
  async executeSql(
    @Body() body: { sql: string; datasets: Record<string, string>; maxRows?: number; projectId?: string },
    @Req() req: any,
  ) {
    const resolvedDatasets = await this.resolveBiDatasetIds(body.datasets || {});
    let rlsFilters: any[] = [];
    let restrictedColumns: string[] = [];

    if (body.projectId) {
      const model = await this.modelRepo.findOne({ where: { projectId: body.projectId } });
      if (model?.rlsPoliciesJson) {
        const userRole = req.user.role;
        for (const p of model.rlsPoliciesJson) {
          if (!p.role || p.role === userRole) {
            if (p.filter) rlsFilters.push(p.filter);
            if (Array.isArray(p.restrictedColumns)) restrictedColumns.push(...p.restrictedColumns);
          }
        }
      }
    }

    const res = await this.biClient.post('/internal/query/sql', {
      sql: body.sql,
      datasets: resolvedDatasets,
      max_rows: body.maxRows || 10000,
      rls_filters: rlsFilters.length ? rlsFilters : undefined,
      restricted_columns: restrictedColumns.length ? restrictedColumns : undefined,
    });

    await this.auditRepo.save(
      this.auditRepo.create({
        userId: req.user.userId,
        userEmail: req.user.email,
        action: 'EXECUTE_SQL',
        resourceType: 'query',
        detailsJson: { rowCount: res.row_count, executionTimeMs: res.execution_time_ms },
      }),
    );

    return res;
  }

  @Get('semantic-models')
  async getSemanticModel(@Query('projectId') projectId: string) {
    let model = await this.modelRepo.findOne({ where: { projectId } });
    if (!model) {
      model = await this.modelRepo.save(
        this.modelRepo.create({
          name: 'Default Semantic Model',
          projectId,
          tablesJson: [],
          relationshipsJson: [],
          measuresJson: [],
          hierarchiesJson: [],
          rlsPoliciesJson: [],
        }),
      );
    }
    return model;
  }

  @Put('semantic-models/:id')
  async updateSemanticModel(@Param('id') id: string, @Body() body: any) {
    const model = await this.modelRepo.findOne({ where: { id } });
    if (!model) throw new NotFoundException('Semantic model not found');
    if (body.name !== undefined) model.name = body.name;
    if (body.tablesJson !== undefined) model.tablesJson = body.tablesJson;
    if (body.relationshipsJson !== undefined) model.relationshipsJson = body.relationshipsJson;
    if (body.measuresJson !== undefined) model.measuresJson = body.measuresJson;
    if (body.hierarchiesJson !== undefined) model.hierarchiesJson = body.hierarchiesJson;
    if (body.rlsPoliciesJson !== undefined) model.rlsPoliciesJson = body.rlsPoliciesJson;
    return this.modelRepo.save(model);
  }

  @Post('semantic-models/:id/query')
  async querySemanticModel(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const model = await this.modelRepo.findOne({ where: { id } });
    if (!model) throw new NotFoundException('Semantic model not found');

    const tables = await Promise.all(
      (model.tablesJson || []).map(async (t: any) => {
        const ds = await this.dsRepo.findOne({ where: [{ id: t.dataset_id }, { biDatasetId: t.dataset_id }] });
        return { ...t, dataset_id: ds ? ds.biDatasetId : t.dataset_id };
      }),
    );

    return this.biClient.post('/internal/query/semantic', {
      tables,
      relationships: model.relationshipsJson || [],
      measures: model.measuresJson || [],
      selected_measures: body.selectedMeasures || [],
      dimensions: body.dimensions || [],
      filters: body.filters || [],
      order_by: body.orderBy || [],
      limit: body.limit || 1000,
    });
  }

  @Post('modeling/suggest-relationships')
  async suggestRelationships(@Body() body: { projectId: string }) {
    const datasets = await this.dsRepo.find({ where: { projectId: body.projectId } });
    return this.biClient.post('/internal/query/modeling/suggest-relationships', {
      datasets: datasets.map((d) => ({ id: d.biDatasetId, name: d.name })),
    });
  }

  @Post('modeling/date-table')
  async createDateTable(@Body() body: { projectId: string; startYear?: number; endYear?: number }, @Req() req: any) {
    const res = await this.biClient.post(
      `/internal/query/modeling/date-table?start_year=${body.startYear || 2022}&end_year=${body.endYear || 2027}`,
      {},
    );
    const ds = await this.dsRepo.save(
      this.dsRepo.create({
        name: 'dim_date',
        projectId: body.projectId,
        biDatasetId: res.dataset_id,
        sourceType: 'generated_date_table',
        rowCount: res.row_count,
        columnCount: 8,
        createdById: req.user.userId,
      }),
    );
    return ds;
  }

  @Post('analytics/:type')
  async runAnalytics(@Param('type') type: string, @Body() body: any) {
    if (body.dataset_id) {
      const ds = await this.dsRepo.findOne({ where: [{ id: body.dataset_id }, { biDatasetId: body.dataset_id }] });
      if (ds) body.dataset_id = ds.biDatasetId;
    }
    return this.biClient.post(`/internal/analytics/${type}`, body);
  }

  @Get('ai/ollama-status')
  ollamaStatus(@Query('baseUrl') baseUrl?: string) {
    return this.biClient.get('/internal/ai/ollama-status', baseUrl ? { base_url: baseUrl } : undefined);
  }

  @Post('ai/nl-query')
  async nlQuery(@Body() body: any, @Req() req: any) {
    const ds = await this.dsRepo.findOne({ where: [{ id: body.datasetId }, { biDatasetId: body.datasetId }] });
    if (!ds) throw new NotFoundException('Dataset not found');

    const columns = ds.schemaJson?.columns || body.columns || [];
    const res = await this.biClient.post('/internal/ai/nl-query', {
      question: body.question,
      dataset_id: ds.biDatasetId,
      table_name: ds.name.replace(/[^a-zA-Z0-9_]/g, '_'),
      columns,
      measures: body.measures || [],
      model: body.model,
      ollama_url: body.ollamaUrl,
    });

    if (body.projectId) {
      await this.aiConvRepo.save(
        this.aiConvRepo.create({
          projectId: body.projectId,
          userId: req.user.userId,
          title: body.question.slice(0, 80),
          messagesJson: [
            { role: 'user', content: body.question },
            { role: 'assistant', content: res.reasoning, sql: res.sql, chart: res.recommended_chart },
          ],
        }),
      );
    }
    return res;
  }

  @Post('ai/generate-dashboard')
  async generateDashboard(@Body() body: { prompt: string; datasetId: string }) {
    const ds = await this.dsRepo.findOne({ where: [{ id: body.datasetId }, { biDatasetId: body.datasetId }] });
    if (!ds) throw new NotFoundException('Dataset not found');
    const columns = ds.schemaJson?.columns || [];
    return this.biClient.post('/internal/ai/generate-dashboard', {
      prompt: body.prompt,
      dataset_id: ds.id,
      table_name: ds.name,
      columns,
    });
  }

  @Post('ai/refine-dashboard')
  refineDashboard(@Body() body: { dashboard: any; instruction: string }) {
    return this.biClient.post('/internal/ai/refine-dashboard', body);
  }
}
