import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createClient as createAdminClient } from '@/lib/supabase/admin';
import DescriptionEditor from '@/components/products/DescriptionEditor';

export const dynamic = 'force-dynamic';

export default async function DescriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const admin = createAdminClient();
  const { data: merchants } = await admin.from('merchants').select('id').eq('user_id', user.id);
  const merchantIds = (merchants || []).map((m: any) => m.id);
  const { data: product } = await admin.from('products')
    .select('id, name, description, description_html, description_original, merchant_id')
    .eq('id', id).in('merchant_id', merchantIds.length ? merchantIds : ['00000000-0000-0000-0000-000000000000']).maybeSingle();
  if (!product) notFound();

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
      <Link href="/dashboard/products" className="text-purple-600 text-sm hover:underline">Back to Products</Link>
      <h1 className="text-2xl font-bold">Product Description - {product.name}</h1>
      <p className="text-sm text-gray-500">Review and edit imported supplier content before publishing. The preview matches the storefront.</p>
      <DescriptionEditor
        productId={product.id}
        productName={product.name}
        initialHtml={product.description_html || product.description || ''}
        originalSupplier={product.description_original || ''}
      />
    </div>
  );
}
