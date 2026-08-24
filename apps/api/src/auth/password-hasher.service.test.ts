import { describe, expect, it } from 'vitest';

import { PasswordHasherService } from './password-hasher.service.js';

describe('PasswordHasherService', () => {
  const hasher = new PasswordHasherService();

  it('creates a salted non-plaintext scrypt hash', async () => {
    const first = await hasher.hash('Correct horse battery staple');
    const second = await hasher.hash('Correct horse battery staple');

    expect(first).not.toContain('Correct horse battery staple');
    expect(first).not.toBe(second);
    await expect(hasher.verify('Correct horse battery staple', first)).resolves.toBe(true);
  });

  it('rejects an incorrect password and malformed hashes', async () => {
    const encoded = await hasher.hash('Correct horse battery staple');

    await expect(hasher.verify('Incorrect password', encoded)).resolves.toBe(false);
    await expect(hasher.verify('anything', 'invalid')).resolves.toBe(false);
  });
});
