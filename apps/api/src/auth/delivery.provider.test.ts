import { afterEach, describe, expect, it, vi } from 'vitest';

import { appEnvironmentSchema } from '../config.js';
import {
  HttpEmailSender,
  HttpSmsSender,
  createEmailSender,
  createSmsSender,
  memoryDeliverySender,
} from './delivery.provider.js';

const httpEnvironment = () =>
  appEnvironmentSchema.parse({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://example.test/accesspulse',
    MESSAGE_DELIVERY_MODE: 'http',
    EMAIL_DELIVERY_URL: 'https://email.example.test/send',
    EMAIL_DELIVERY_TOKEN: 'email-provider-token',
    EMAIL_FROM: 'verify@example.test',
    SMS_DELIVERY_URL: 'https://sms.example.test/send',
    SMS_DELIVERY_TOKEN: 'sms-provider-token',
    SMS_FROM: 'AccessPulse',
  });

afterEach(() => vi.unstubAllGlobals());

describe('message delivery mode', () => {
  it('defaults development and test delivery to deterministic memory adapters', () => {
    const environment = appEnvironmentSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://example.test/accesspulse',
    });
    expect(environment.MESSAGE_DELIVERY_MODE).toBe('memory');
    expect(createEmailSender(environment)).toBe(memoryDeliverySender);
    expect(createSmsSender(environment)).toBe(memoryDeliverySender);
  });

  it('allows explicitly configured HTTP delivery during local development', () => {
    const environment = httpEnvironment();
    expect(createEmailSender(environment)).toBeInstanceOf(HttpEmailSender);
    expect(createSmsSender(environment)).toBeInstanceOf(HttpSmsSender);
  });

  it('keeps email delivery available when SMS is not configured', async () => {
    const environment = appEnvironmentSchema.parse({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://example.test/accesspulse',
      MESSAGE_DELIVERY_MODE: 'http',
      EMAIL_DELIVERY_URL: 'https://email.example.test/send',
      EMAIL_DELIVERY_TOKEN: 'email-provider-token',
      EMAIL_FROM: 'verify@example.test',
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    await createEmailSender(environment).send({
      to: 'person@example.test',
      subject: 'Verify account',
      text: 'verification link',
    });
    await expect(
      createSmsSender(environment).send({ to: '+919876543210', text: '123456' }),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'MESSAGE_DELIVERY_UNAVAILABLE' },
    });
  });

  it('rejects incomplete or insecure HTTP delivery configuration', () => {
    const missing = appEnvironmentSchema.safeParse({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://example.test/accesspulse',
      MESSAGE_DELIVERY_MODE: 'http',
    });
    expect(missing.success).toBe(false);

    const insecure = appEnvironmentSchema.safeParse({
      ...httpEnvironment(),
      EMAIL_DELIVERY_URL: 'http://email.example.test/send',
    });
    expect(insecure.success).toBe(false);
  });

  it('rejects memory delivery in production', () => {
    const result = appEnvironmentSchema.safeParse({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://example.test/accesspulse',
      MESSAGE_DELIVERY_MODE: 'memory',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({ path: ['MESSAGE_DELIVERY_MODE'] }),
      );
    }
  });

  it('sends stable HTTP headers and JSON without exposing provider failures', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await createEmailSender(httpEnvironment()).send({
      to: 'person@example.test',
      subject: 'Verify account',
      text: 'sensitive message body',
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://email.example.test/send');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer email-provider-token',
      'content-type': 'application/json',
      'user-agent': 'AccessPulse/1.0',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'verify@example.test',
      to: 'person@example.test',
      subject: 'Verify account',
      text: 'sensitive message body',
    });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(
      createEmailSender(httpEnvironment()).send({
        to: 'person@example.test',
        subject: 'Verify account',
        text: 'secret value must not be returned',
      }),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'MESSAGE_DELIVERY_UNAVAILABLE' },
    });
  });
});
