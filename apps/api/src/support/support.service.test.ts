import { beforeEach, describe, expect, it } from 'vitest';

import { MemoryDeliverySender } from '../auth/delivery.provider.js';
import { appEnvironmentSchema } from '../config.js';
import { SupportService } from './support.service.js';

const input = {
  name: 'Alex Customer',
  email: 'alex@example.test',
  subject: 'Scan results question',
  message: 'I need help understanding the latest scan results.',
};

describe('SupportService', () => {
  let sender: MemoryDeliverySender;

  beforeEach(() => {
    sender = new MemoryDeliverySender();
  });

  it('delivers a bounded support request only to the configured inbox', async () => {
    const environment = appEnvironmentSchema.parse({
      DATABASE_URL: 'postgresql://local.test/accesspulse',
      SUPPORT_EMAIL: 'configured-support@example.test',
    });
    const service = new SupportService(sender, environment);

    await service.submit(input, 'correlation-id');

    expect(sender.emails).toHaveLength(1);
    expect(sender.emails[0]).toMatchObject({
      to: 'configured-support@example.test',
      subject: '[AccessPulse support] Scan results question',
    });
    expect(sender.emails[0]?.text).toContain('Reply email: alex@example.test');
    expect(sender.emails[0]?.text).toContain('Correlation ID: correlation-id');
  });

  it('fails honestly without capturing a message when no support inbox is configured', async () => {
    const environment = appEnvironmentSchema.parse({
      DATABASE_URL: 'postgresql://local.test/accesspulse',
    });
    const service = new SupportService(sender, environment);

    await expect(service.submit(input, 'correlation-id')).rejects.toMatchObject({
      status: 503,
    });
    expect(sender.emails).toHaveLength(0);
  });
});
