import { notFound } from 'next/navigation';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import type { Metadata } from 'next';
import ProductDetailClient from '@/components/storefront/ProductDetailClient';
import { resolveProductDescription } from '@/lib/products/description';

export const dynamic = 'force-dynamic';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeImage(images: any): string | null {
  const first = Array.isArray(images) ? images[0] : images;
  const url = typeof first === 'string' ? first : first && typeof first === 'object' ? first.url : null;
  return url && (url.startsWith('http') || url.startsWith('/')) ? url : null;
}

async function findProduct(admin: any, merchantId: string, identifier: string) {
  const { data: bySlug } = await admin.from('products').select('*').eq('merchant_id', merchantId).eq('is_active', true).eq('slug', identifier).maybeSingle();
  if (bySlug) return bySlug;
  if (UUID_REGEX.test(identifier)) {
    const { data: byId } = await admin.from('products').select('*').eq('merchant_id', merchantId).eq('is_active', true).eq('id', identifier).maybeSingle();
    if (byId) return byId;
  }
  return null;
}

export async function generateMetadata({ params }: { params: Promise<{ store_slug: string; identifier: string }> }): Promise<Metadata> {
  const { store_slug, identifier } = await params;
  const admin = createAdminClient();
  const { data: merchant } = await admin.from('merchants').select('id, store_name').eq('store_slug', store_slug).maybeSingle();
  if (!merchant) return { title: 'Product Not Found' };
  const product = await findProduct(admin, merchant.id, decodeURIComponent(identifier));
  if (!product) return { title: 'Product Not Found' };
  const imageUrl = safeImage(product.images);
  return {
    title: `${product.name} | ${merchant.store_name}`,
    description: product.description,
    openGraph: { title: product.name, description: product.description, url: `https://${store_slug}.orizzoncart.com.ng/p/${product.slug || product.id}`, images: imageUrl ? [{ url: imageUrl, width: 800, height: 600 }] : [], type: 'website' },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ store_slug: string; identifier: string }> }) {
  const { store_slug, identifier } = await params;
  const admin = createAdminClient();
  const { data: merchant } = await admin.from('merchants').select('*').eq('store_slug', store_slug).maybeSingle();
  if (!merchant) notFound();

  const expired =
    merchant.maintenance_expires_at &&
    new Date(merchant.maintenance_expires_at) < new Date();

  const isShowcaseMode =
    merchant.is_active !== true ||
    merchant.is_verified !== true ||
    merchant.is_on_marketplace !== true ||
    merchant.cart_status !== 'ENABLED' ||
    merchant.checkout_status !== 'ENABLED' ||
    merchant.payment_receiving_status !== 'ACTIVE' ||
    !!expired;

  const product = await findProduct(admin, merchant.id, decodeURIComponent(identifier));
  if (!product) notFound();
  product.description_html = resolveProductDescription(product).html ?? product.description_html;
  
  // Fetch review count
  const { data: reviews } = await admin.from('product_reviews').select('rating').eq('product_id', product.id).eq('is_approved', true);
  product.reviewCount = reviews?.length || 0;
  
  const { data: relatedProducts } = await admin.from('products').select('id, name, price, images, slug').eq('merchant_id', merchant.id).eq('is_active', true).neq('id', product.id).limit(4);
  
  return <ProductDetailClient product={product} merchant={merchant} relatedProducts={relatedProducts || []} isShowcaseMode={isShowcaseMode} />;
}
