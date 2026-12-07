import { Test } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import * as fs from 'fs';

describe('KYRON BI NestJS API', () => {
  let app: INestApplication;
  const dbPath = './test_kyron.sqlite';

  beforeAll(async () => {
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    process.env.DB_TYPE = 'sqlite';
    process.env.SQLITE_DB_PATH = dbPath;
    process.env.RUN_MIGRATIONS = 'true';
    process.env.DISABLE_SCHEDULER = 'true';
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: false, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it('registers, logs in, creates workspace/project, and creates/reopens dashboard', async () => {
    const reg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email: 'alice@kyronbi.dev', password: 'Password123!', name: 'Alice Analyst' })
      .expect(201);

    expect(reg.body.accessToken).toBeDefined();
    const token = reg.body.accessToken;

    const home = await request(app.getHttpServer())
      .get('/api/v1/home')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(home.body.workspaces.length).toBeGreaterThanOrEqual(1);
    const projectId = home.body.recentProjects[0].id;

    const dash = await request(app.getHttpServer())
      .post('/api/v1/dashboards')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Executive Revenue Dashboard',
        projectId,
        specJson: { pages: [{ id: 'page_1', name: 'Overview', visuals: [], filters: [] }] },
      })
      .expect(201);

    const reopened = await request(app.getHttpServer())
      .get(`/api/v1/dashboards/${dash.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(reopened.body.title).toBe('Executive Revenue Dashboard');

    // Automation Job creation & execution
    const job = await request(app.getHttpServer())
      .post('/api/v1/automation/jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Daily Refresh',
        projectId,
        jobType: 'dataset_refresh',
        cronExpression: '*/5 * * * *',
        configJson: { notifyEmail: 'alerts@kyronbi.dev' },
      })
      .expect(201);

    const ran = await request(app.getHttpServer())
      .post(`/api/v1/automation/jobs/${job.body.id}/run`)
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    expect(ran.body.lastRunAt).toBeDefined();
  });
});
