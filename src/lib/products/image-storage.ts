import { createHash } from 'crypto';

const BUCKET = 'product-images';
const OWN_MARKER = '/storage/v1/object/public/' + BUCKET + '/';

/** Copy a remote image into permanent public storage; fall back to the original URL on any failure. */
export async function persistImageUrl(admin: any, url: string): Promise<string> {
  try {
    if (!url || !new RegExp('^https?://', 'i').test(url)) return url;
    if (url.includes(OWN_MARKER)) return url;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return url;
    const ct = res.headers.get('content-type') || 'image/jpeg';
    if (!ct.startsWith('image/')) return url;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 5000000) return url;
    const hash = createHash('sha1').update(url).digest('hex').slice(0, 16);
    const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
    const objectPath = 'cj/' + hash + '.' + ext;
    const { error } = await admin.storage.from(BUCKET).upload(objectPath, buf, { contentType: ct, upsert: true });
    if (error) return url;
    const { data } = admin.storage.from(BUCKET).getPublicUrl(objectPath);
    return (data && data.publicUrl) || url;
  } catch {
    return url;
  }
}

/** Persist the primary product photos (first 12) in place; leave the rest as-is. */
export async function persistImagesInPlace(admin: any, images: Array<{ url: string }>): Promise<void> {
  await Promise.all(images.slice(0, 12).map(async (im) => { im.url = await persistImageUrl(admin, im.url); }));
}
