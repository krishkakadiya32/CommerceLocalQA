import { ArgumentsHost, Catch, HttpException, Logger, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';

import type { AccessPulseRequest } from './request-context.js';

interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  correlationId: string;
  details?: Record<string, unknown>;
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<AccessPulseRequest>();
    const response = context.getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const raw = exception instanceof HttpException ? exception.getResponse() : undefined;
    const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const code = typeof body.code === 'string' ? body.code : this.defaultCode(status);
    const title = typeof body.title === 'string' ? body.title : this.defaultTitle(status);
    const detail =
      typeof body.detail === 'string' ? body.detail : 'The request could not be completed.';
    const details = this.isRecord(body.details) ? body.details : undefined;
    const correlationId = request.correlationId ?? 'unavailable';

    if (status >= 500) {
      const databaseCode =
        this.isRecord(exception) &&
        typeof exception.code === 'string' &&
        /^P\d{4}$/.test(exception.code)
          ? exception.code
          : undefined;
      const cause =
        this.isRecord(exception) && this.isRecord(exception.cause) ? exception.cause : null;
      const sqlState =
        cause && typeof cause.originalCode === 'string' && /^[0-9A-Z]{5}$/.test(cause.originalCode)
          ? cause.originalCode
          : undefined;
      this.logger.error({
        event: 'request_failed',
        status,
        code,
        correlationId,
        ...(databaseCode ? { databaseCode } : {}),
        ...(sqlState ? { sqlState } : {}),
      });
    }

    const problem: ProblemDetails = {
      type: `https://accesspulse.local/problems/${code.toLowerCase()}`,
      title,
      status,
      code,
      detail,
      correlationId,
      ...(details ? { details } : {}),
    };
    response.status(status).type('application/problem+json').json(problem);
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private defaultCode(status: number): string {
    if (status === 429) return 'RATE_LIMITED';
    return status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_REJECTED';
  }

  private defaultTitle(status: number): string {
    return status >= 500 ? 'Internal server error' : 'Request rejected';
  }
}
