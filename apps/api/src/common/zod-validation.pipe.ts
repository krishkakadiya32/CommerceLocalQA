import { HttpStatus, type PipeTransform } from '@nestjs/common';
import { type ZodType } from 'zod';

import { AppException } from './app.exception.js';

export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new AppException(HttpStatus.BAD_REQUEST, {
        code: 'INVALID_INPUT',
        title: 'Invalid input',
        detail: 'One or more request fields are invalid.',
        details: {
          fields: result.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            code: issue.code,
          })),
        },
      });
    }
    return result.data;
  }
}
