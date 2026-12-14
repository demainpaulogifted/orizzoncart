import { describe, it, expect, vi, afterEach } from 'vitest';
import { persistImageUrl } from '@/lib/products/image-storage';

const admin = { storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p: string) => ({ data: { publicUrl: 'https://x.supabase.co/storage/v1/object/public/product-images/' + p } }) }) } };

afterEach(() => vi.unstubAllGlobals());

describe('persistImageUrl', () => {
  it('returns non-http values unchanged', async () => {
    expect(await persistImageUrl(admin, '')).toBe('');
    expect(await persistImageUrl(admin, 'data:image/png;base64,xx')).toBe('data:image/png;base64,xx');
  });
  it('keeps already-persisted URLs', async () => {
    const u = 'https://x.supabase.co/storage/v1/object/public/product-images/cj/a.jpg';
    expect(await persistImageUrl(admin, u)).toBe(u);
  });
  it('falls back to original when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    expect(await persistImageUrl(admin, 'https://cj.test/a.jpg')).toBe('https://cj.test/a.jpg');
  });
  it('uploads and returns the public URL on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new ArrayBuffer(8) })));
    const out = await persistImageUrl(admin, 'https://cj.test/a.jpg');
    expect(out).toContain('/storage/v1/object/public/product-images/cj/');
  });
});
