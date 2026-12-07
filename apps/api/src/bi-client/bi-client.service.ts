import { Injectable, HttpException } from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import * as FormData from 'form-data';

@Injectable()
export class BiClientService {
  private readonly client: AxiosInstance;
  private readonly baseUrl: string;
  private readonly internalToken: string;

  constructor() {
    this.baseUrl = process.env.BI_ENGINE_URL || 'http://localhost:8000';
    this.internalToken =
      process.env.INTERNAL_SERVICE_TOKEN || 'kyron_internal_token_change_in_production';

    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 45000,
      headers: {
        'X-Internal-Service-Token': this.internalToken,
      },
    });
  }

  private handleError(err: any): never {
    const status = err?.response?.status || 502;
    const detail = err?.response?.data?.detail || err?.message || 'BI Engine error';
    throw new HttpException(detail, status);
  }

  async health() {
    try {
      const { data } = await this.client.get('/health');
      return data;
    } catch (err) {
      this.handleError(err);
    }
  }

  async post(path: string, body: any, correlationId?: string) {
    try {
      const { data } = await this.client.post(path, body, {
        headers: correlationId ? { 'X-Correlation-ID': correlationId } : {},
      });
      return data;
    } catch (err) {
      this.handleError(err);
    }
  }

  async get(path: string, params?: any, correlationId?: string) {
    try {
      const { data } = await this.client.get(path, {
        params,
        headers: correlationId ? { 'X-Correlation-ID': correlationId } : {},
      });
      return data;
    } catch (err) {
      this.handleError(err);
    }
  }

  async uploadFile(path: string, file: Express.Multer.File, extraFields?: Record<string, string>) {
    try {
      const form = new FormData();
      form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
      if (extraFields) {
        for (const [k, v] of Object.entries(extraFields)) {
          if (v !== undefined && v !== null) form.append(k, String(v));
        }
      }
      const { data } = await this.client.post(path, form, {
        headers: {
          ...form.getHeaders(),
          'X-Internal-Service-Token': this.internalToken,
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
      });
      return data;
    } catch (err) {
      this.handleError(err);
    }
  }

  async downloadBinary(path: string, body: any) {
    try {
      const resp = await this.client.post(path, body, { responseType: 'arraybuffer' });
      return {
        buffer: Buffer.from(resp.data),
        contentType: resp.headers['content-type'],
        disposition: resp.headers['content-disposition'],
      };
    } catch (err) {
      this.handleError(err);
    }
  }
}
