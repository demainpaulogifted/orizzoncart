/** AES-256-GCM encryption for CJ credentials at rest. Server-only. */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const PREFIX = 'enc:v1:';

function key(): Buffer | null {
  const secret = process.env.CJ_CREDENTIALS_ENCRYPTION_KEY;
  if (!secret || secret.length < 16) return null;
  return scryptSync(secret, 'orizzoncart-cj-v1', 32);
}

export function isEncrypted(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptSecret(plain: string | null | undefined): string | null {
  if (!plain) return plain ?? null;
  const k = key();
  if (!k || isEncrypted(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

export function decryptSecret(value: string | null | undefined): string | null {
  if (!value) return value ?? null;
  if (!isEncrypted(value)) return value;
  const k = key();
  if (!k) throw new Error('CJ_CREDENTIALS_ENCRYPTION_KEY is required to read encrypted CJ credentials.');
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  const iv = raw.subarray(0, 12), tag = raw.subarray(12, 28), data = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}
