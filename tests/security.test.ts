import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { selectActiveMerchant } from '@/lib/active-merchant';
import { encryptSecret, decryptSecret, isEncrypted } from '@/lib/dropshipping/cj/credentials';

describe('active-store isolation', () => {
  const stores = [{ id: 'A' }, { id: 'B' }];
  it('cookie selection honoured', () => { expect(selectActiveMerchant(stores, 'B')?.id).toBe('B'); });
  it('multiple stores + missing selection -> null (no silent first-store fallback)', () => { expect(selectActiveMerchant(stores, undefined)).toBeNull(); });
  it('multiple stores + invalid selection -> null', () => { expect(selectActiveMerchant(stores, 'C')).toBeNull(); });
  it('single store resolves unambiguously', () => { expect(selectActiveMerchant([{ id: 'A' }], undefined)?.id).toBe('A'); });
  it('no stores -> null', () => { expect(selectActiveMerchant([], 'A')).toBeNull(); });
});

describe('credential encryption at rest', () => {
  const OLD = process.env.CJ_CREDENTIALS_ENCRYPTION_KEY;
  beforeAll(() => { process.env.CJ_CREDENTIALS_ENCRYPTION_KEY = 'unit-test-secret-key-32-characters-long!'; });
  afterAll(() => { if (OLD === undefined) delete process.env.CJ_CREDENTIALS_ENCRYPTION_KEY; else process.env.CJ_CREDENTIALS_ENCRYPTION_KEY = OLD; });

  it('round-trips a CJ API key; ciphertext is not the plaintext', () => {
    const key = 'CJUserNum@api@abcdef1234567890';
    const enc = encryptSecret(key)!;
    expect(isEncrypted(enc)).toBe(true);
    expect(enc).not.toContain('abcdef1234567890');
    expect(decryptSecret(enc)).toBe(key);
  });
  it('legacy plaintext rows still readable (migration-safe)', () => {
    expect(decryptSecret('plaintext-legacy-key')).toBe('plaintext-legacy-key');
  });
  it('already-encrypted values are not double encrypted', () => {
    const enc = encryptSecret('x')!;
    expect(encryptSecret(enc)).toBe(enc);
  });
  it('wrong key fails closed', () => {
    const enc = encryptSecret('secret')!;
    process.env.CJ_CREDENTIALS_ENCRYPTION_KEY = 'a-different-secret-key-32-characters!!';
    expect(() => decryptSecret(enc)).toThrow();
    process.env.CJ_CREDENTIALS_ENCRYPTION_KEY = 'unit-test-secret-key-32-characters-long!';
  });
  it('null passthrough', () => { expect(encryptSecret(null)).toBeNull(); expect(decryptSecret(null)).toBeNull(); });
});
