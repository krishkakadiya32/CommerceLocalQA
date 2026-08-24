import { HttpException } from '@nestjs/common';

export interface AppExceptionBody {
  code: string;
  title: string;
  detail: string;
  details?: Record<string, unknown>;
}

export class AppException extends HttpException {
  constructor(status: number, body: AppExceptionBody) {
    super(body, status);
  }
}
