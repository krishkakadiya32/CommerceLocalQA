import { describe, expect, it } from 'vitest';

import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('returns a UTC liveness response with the product boundary', () => {
    const response = new HealthController().getLiveness();

    expect(response.status).toBe('ok');
    expect(response.time).toMatch(/Z$/);
    expect(response.disclaimer).toContain('not a compliance certificate');
  });
});
